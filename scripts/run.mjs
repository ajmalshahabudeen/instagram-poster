import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs"
import { get } from "node:https"
import { isIPv4 } from "node:net"
import { homedir, networkInterfaces } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const url = "https://localhost:38467"
const colors = { STEP: 36, OK: 32, RETRY: 33, WARN: 33, ERROR: 31 }
function say(level, message) {
  const stream =
    level === "ERROR" || level === "WARN" ? process.stderr : process.stdout
  const label = "[" + level + "]"
  const color =
    stream.isTTY && !("NO_COLOR" in process.env) && process.env.TERM !== "dumb"
  stream.write(
    (color ? "\x1b[1;" + colors[level] + "m" + label + "\x1b[0m" : label) +
      " " +
      message +
      "\n"
  )
}

// Stream long operations as they run, keeping a short diagnostic for retry decisions.
function command(program, args, { live = false, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      timeout,
    })
    let tail = ""
    for (const [source, output] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      source.on("data", (chunk) => {
        tail = (tail + chunk).slice(-4096)
        if (live) output.write(chunk)
      })
    }
    child.on("error", reject)
    child.on("close", (code, signal) => {
      if (code === 0) resolve(tail.trim())
      else
        reject(
          new Error(tail.trim() || program + " exited with " + (signal || code))
        )
    })
  })
}

function permanent(error) {
  return (
    error.code === "ENOENT" ||
    /permission denied|access is denied|no space left|port is already allocated|address already in use|only one usage of each socket address|unknown flag|dockerfile parse error/i.test(
      error.message
    )
  )
}

async function retry(
  label,
  operation,
  waits,
  shouldRetry = (error) => !permanent(error)
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      if (attempt >= waits.length || !shouldRetry(error)) throw error
      const seconds = waits[attempt]
      const detail = error.message.split(/\r?\n/).filter(Boolean).at(-1)
      say(
        "RETRY",
        label +
          " — " +
          detail +
          ". Attempt " +
          (attempt + 2) +
          "/" +
          (waits.length + 1) +
          " in " +
          seconds +
          "s."
      )
      await delay(seconds * 1000)
    }
  }
}

function launch(program, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    })
    child.once("error", reject)
    child.once("spawn", () => {
      child.unref()
      resolve()
    })
  })
}

async function wakeKiri() {
  say("STEP", "Starting Kiri and waiting for its engine.")
  if (process.platform === "win32") {
    const app = join(process.env.LOCALAPPDATA || "", "Kiri", "kiri-win.exe")
    if (!existsSync(app))
      throw new Error(
        "Open Kiri from the Start menu and complete its first-run setup."
      )
    await launch(app, [])
  } else if (process.platform === "darwin") {
    await command("open", ["-a", "Kiri"], { timeout: 10000 })
  } else {
    await command("systemctl", ["--no-ask-password", "start", "kiri.service"], {
      timeout: 15000,
    })
  }
}

function configuredIP() {
  if (!existsSync(".poster/sni.caddy")) return null
  const ip = readFileSync(".poster/sni.caddy", "utf8").trim().split(/\s+/)[1]
  return isIPv4(ip || "") ? ip : null
}

function checkHealth(address, ca) {
  return new Promise((resolve, reject) => {
    const req = get(address + "/api/health", { ca }, (res) => {
      let body = ""
      res.setEncoding("utf8")
      res.on("data", (chunk) => {
        body = (body + chunk).slice(-1024)
      })
      res.on("error", reject)
      res.on("end", () => {
        try {
          if (res.statusCode !== 200 || JSON.parse(body).ok !== true)
            throw new Error(
              "Unexpected health response (HTTP " + res.statusCode + ")"
            )
          resolve()
        } catch (error) {
          reject(error)
        }
      })
    })
    const timer = setTimeout(
      () => req.destroy(new Error("Health check timed out")),
      5000
    )
    req.on("close", () => clearTimeout(timer))
    req.on("error", reject)
  })
}

async function openDashboard() {
  if (process.platform === "win32")
    return launch("rundll32.exe", ["url.dll,FileProtocolHandler", url])
  if (process.platform === "darwin")
    return command("open", [url], { timeout: 10000 })
  if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)
    return launch("xdg-open", [url])
  say("STEP", "Headless session. Open the dashboard link on your device.")
}

async function main() {
  const flags = process.argv.slice(2)
  if (flags.includes("--help")) {
    console.log(
      "Usage: run.bat or ./run.sh [--build] [--no-open]\n  --build    Rebuild the application images after source changes.\n  --no-open  Start and verify the app without opening a browser."
    )
    return
  }
  for (const flag of flags) {
    if (!["--build", "--no-open"].includes(flag))
      throw new Error(
        "Unknown option " + flag + ". Use --help to see launcher options."
      )
  }
  say("STEP", "Checking Docker Compose and Kiri.")
  const bundled =
    process.platform === "darwin"
      ? join(homedir(), ".kiri/bin/docker")
      : process.platform === "win32"
        ? join(process.env.LOCALAPPDATA || "", "Kiri", "bin", "docker.exe")
        : "/usr/libexec/kiri/docker"
  const docker = existsSync(bundled) ? bundled : "docker"
  const connection = ["--context", "kiri"]
  try {
    say("OK", await command(docker, ["compose", "version"], { timeout: 10000 }))
  } catch (error) {
    throw new Error(
      "Install Kiri with its Docker CLI and Compose plugin. " + error.message
    )
  }
  if (process.platform === "linux") {
    try {
      await command(docker, ["context", "inspect", "kiri"], { timeout: 5000 })
    } catch {
      connection.splice(0, 2, "--host", "unix:///run/kiri/docker.sock")
    }
  }
  const engine = () =>
    command(
      docker,
      [...connection, "version", "--format", "{{.Server.Version}}"],
      { timeout: 6000 }
    )
  let version
  try {
    version = await engine()
  } catch (error) {
    if (permanent(error)) throw error
    try {
      await wakeKiri()
    } catch (wakeError) {
      say("WARN", wakeError.message + " Open Kiri if it is stopped.")
    }
    version = await retry("Kiri engine", engine, [2, 4, 8, 12, 15])
  }
  say("OK", "Kiri engine " + version + " is ready.")
  const compose = (args, options) =>
    command(
      docker,
      [
        ...connection,
        "compose",
        "-f",
        "compose.yaml",
        "-p",
        "instagram-poster",
        ...args,
      ],
      options
    )

  say("STEP", "Preparing local credentials and HTTPS configuration.")
  const previous = configuredIP()
  const addresses = Object.values(networkInterfaces()).flat().filter(Boolean)
  const keepAddress =
    previous && addresses.some((item) => item.address === previous)
  await command(process.execPath, [
    "scripts/setup.mjs",
    ...(keepAddress ? [previous] : []),
  ])
  const ip = configuredIP()
  await compose(["config", "--quiet"], { timeout: 15000 })

  let build = flags.includes("--build")
  if (!build) {
    try {
      await command(
        docker,
        [
          ...connection,
          "image",
          "inspect",
          "--format",
          "{{.Id}}",
          "instagram-poster-web",
          "instagram-poster-python",
        ],
        { timeout: 15000 }
      )
    } catch (error) {
      if (!/no such (image|object)|image .*not found/i.test(error.message))
        throw error
      build = true
    }
  }
  say(
    "STEP",
    build
      ? "Building images and starting all services. The first build can take several minutes."
      : "Starting services from the existing images."
  )
  try {
    await retry(
      "Compose startup",
      () =>
        compose(
          [
            "up",
            build ? "--build" : "--no-build",
            "-d",
            "--wait",
            "--wait-timeout",
            "180",
          ],
          { live: true }
        ),
      [3, 8]
    )
    if (previous && ip !== previous) {
      say("STEP", "Applying the new Wi-Fi address to the HTTPS gateway.")
      await retry(
        "Gateway startup",
        () =>
          compose(["up", "-d", "--no-deps", "--force-recreate", "gateway"], {
            live: true,
          }),
        [3, 8]
      )
    }
    say(
      "STEP",
      "Exporting the local certificate and checking HTTPS on port 38467."
    )
    const cert = join(".poster", "root-" + randomUUID() + ".crt")
    try {
      await retry(
        "Certificate export",
        () =>
          compose(
            ["cp", "gateway:/data/caddy/pki/authorities/local/root.crt", cert],
            { timeout: 15000 }
          ),
        [2, 4, 8]
      )
      const ca = readFileSync(cert)
      await retry(
        "Dashboard readiness",
        () => checkHealth(url, ca),
        [2, 4, 8, 12]
      )
      renameSync(cert, ".poster/poster-root.crt")
    } finally {
      rmSync(cert, { force: true })
    }
  } catch (error) {
    say(
      "WARN",
      "Service status follows. For details run: docker " +
        connection.join(" ") +
        " compose logs --tail 40"
    )
    await compose(["ps", "-a"], { live: true, timeout: 10000 }).catch(() => {})
    throw error
  }
  say("OK", "Instagram Poster is ready: " + url)
  if (ip && ip !== "127.0.0.1") {
    const lan = "https://" + ip + ":38467"
    try {
      await checkHealth(lan, readFileSync(".poster/poster-root.crt"))
      say("OK", "Same Wi-Fi: " + lan)
    } catch (error) {
      say(
        "WARN",
        "Wi-Fi address " +
          lan +
          " did not pass its HTTPS check: " +
          error.message
      )
    }
  }
  console.log(
    "Dashboard password: .poster/dashboard-password.txt\nLocal certificate:  .poster/poster-root.crt"
  )
  if (!flags.includes("--no-open")) {
    try {
      await openDashboard()
    } catch (error) {
      say("WARN", "Open " + url + " in your browser. " + error.message)
    }
  }
}

main().catch((error) => {
  say("ERROR", error.message)
  process.exitCode = 1
})
