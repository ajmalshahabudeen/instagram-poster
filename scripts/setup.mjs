import { randomBytes, scryptSync } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { networkInterfaces } from "node:os"
import { isIPv4 } from "node:net"
import { createSocket } from "node:dgram"

const dir = ".poster/secrets"
mkdirSync(dir, { recursive: true, mode: 0o700 })
function initialize(path, create) {
  if (!existsSync(path))
    writeFileSync(path, create(), { flag: "wx", mode: 0o600 })
}
initialize(dir + "/internal", () => randomBytes(32).toString("hex"))
initialize(dir + "/key", () => randomBytes(32).toString("base64url") + "=")
initialize(".poster/dashboard-password.txt", () =>
  randomBytes(18).toString("base64url")
)
initialize(dir + "/password", () => {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(
    readFileSync(".poster/dashboard-password.txt", "utf8").trim(),
    salt,
    32
  )
  return salt + ":" + hash.toString("hex")
})
const addrs = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === "IPv4" && !n.internal)
  .map((n) => n.address)
async function defaultAddress() {
  const socket = createSocket("udp4")
  try {
    // Ask the OS which interface it would route through. No datagram is sent.
    await new Promise((resolve, reject) => {
      socket.once("error", reject)
      socket.connect(9, "192.0.2.1", resolve)
    })
    return socket.address().address
  } catch {
    return addrs[0] ?? "127.0.0.1"
  } finally {
    socket.close()
  }
}
const lan = process.argv[2] ?? await defaultAddress()
if (!isIPv4(lan)) throw new Error("Supply the local server's Wi-Fi IPv4 address.")
writeFileSync(".poster/sni.caddy", "default_sni " + lan + "\n")
const hosts = ["localhost", lan].map(
  (host) => host + ":38467"
)
writeFileSync(
  ".poster/hosts.caddy",
  hosts.join(", ") + " {\n    import poster\n}\n"
)
console.log("Dashboard password saved in .poster/dashboard-password.txt")
console.log(hosts.map((host) => "https://" + host).join("\n"))
