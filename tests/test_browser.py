"""Browser smoke test on the running dashboard. Publishing requests use local fixtures."""
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

URL = "https://localhost:38467"


class DashboardBrowser(unittest.TestCase):
    def test_disconnect_confirmation(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page(ignore_https_errors=True)
            state = {"accounts": [{"id": "123", "username": "fixture", "status": "connected"}],
                     "posts": [], "tracks": []}
            requests = []
            def disconnect(route):
                requests.append(route.request.method)
                if len(requests) == 1:
                    route.fulfill(status=409, json={"detail": "A post is being published."})
                else:
                    state["accounts"][0]["status"] = "disconnected"
                    route.fulfill(json={"ok": True})
            page.route("**/api/**", lambda route: route.abort())
            page.route_web_socket("**/api/events", lambda ws: None)
            page.route("**/api/state?*", lambda route: route.fulfill(json=state))
            page.route("**/api/accounts/123/disconnect", disconnect)
            page.goto(URL)
            page.get_by_role("button", name="Accounts", exact=True).click()
            trigger = page.get_by_role("button", name="Disconnect @fixture", exact=True)
            trigger.click()
            dialog = page.get_by_role("alertdialog", name="Disconnect @fixture?")
            dialog.get_by_role("button", name="Cancel").click()
            self.assertEqual(requests, [])
            trigger.click()
            dialog.get_by_role("button", name="Disconnect account").click()
            expect(dialog.get_by_role("alert")).to_contain_text("being published")
            dialog.get_by_role("button", name="Disconnect account").click()
            expect(page.get_by_text("Disconnected", exact=True)).to_be_visible()
            page.get_by_role("button", name="Reconnect", exact=True).click()
            expect(page.get_by_label("Instagram username")).to_have_value("fixture")
            self.assertEqual(requests, ["POST", "POST"])
            browser.close()

    def test_queue_history_and_follow(self):
        ist = timezone(timedelta(hours=5, minutes=30))
        now = datetime.now(ist)
        older = (now.replace(day=1) - timedelta(days=1)).replace(day=10)
        def post(index, status="scheduled", due=now, published=None):
            return dict(id=str(index), status=status, caption=f"Post {index}", due=due.isoformat(),
                        publishedAt=published.isoformat() if published else None, format="reel",
                        reason="", track=None, permalink=None,
                        items=[{"asset": {"id": str(index), "kind": "image", "name": f"{index}.png"}}])

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            for width in (390, 1280):
                with self.subTest(width=width):
                    posts = [post(i, due=now + timedelta(days=1)) for i in range(36)]
                    posts.extend([post(40, "published", older, now),
                                  post(41, "published", older, older),
                                  post(42, "published", older, older + timedelta(days=2))])
                    state = {"accounts": [{"id": "123", "username": "fixture", "status": "connected"}],
                             "tracks": [], "posts": posts}
                    page = browser.new_page(viewport={"width": width, "height": 800}, ignore_https_errors=True)
                    sockets = []
                    page.route_web_socket("**/api/events", lambda ws: sockets.append(ws))
                    page.route("**/api/state?*", lambda route: route.fulfill(json=state))
                    page.route("**/api/media/*/thumb", lambda route: route.fulfill(
                        content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg"/>'))
                    page.goto(URL)
                    row = lambda i: page.locator(f'[data-queue-post="{i}"]:visible')
                    expect(row(40)).to_be_visible()
                    expect(row(41)).to_have_count(0)
                    expect(row(35)).to_be_visible()
                    page.get_by_role("button", name="Published history").click()
                    calendar = page.locator('[data-slot="calendar"]')
                    calendar.get_by_role("button", name="Previous", exact=False).click()
                    expect(calendar.get_by_text("11", exact=True).locator("xpath=ancestor-or-self::*[@aria-disabled='true'][1]")).to_have_count(1)
                    calendar.get_by_text("10", exact=True).click()
                    expect(row(41)).to_be_visible()
                    expect(row(40)).to_have_count(0)
                    expect(row(35)).to_be_visible()
                    page.get_by_role("button", name="Back to today").click()
                    expect(row(40)).to_be_visible()
                    def refresh():
                        sockets[-1].send('{"event":"refresh"}')
                    def wait_for_scroll_idle():
                        page.wait_for_function(
                            "!document.documentElement.classList.contains('lenis-scrolling')"
                        )
                    page.wait_for_function("document.documentElement.classList.contains('lenis')")
                    # A post already in the upper half should leave the viewport alone.
                    start = page.evaluate("scrollY")
                    posts[0]["status"] = "preparing"
                    refresh()
                    expect(row(0).get_by_text("Preparing media", exact=True)).to_be_visible()
                    self.assertEqual(page.evaluate("scrollY"), start)
                    posts[0].update(status="published", publishedAt=now.isoformat())
                    posts[16]["status"] = "preparing"
                    refresh()
                    page.wait_for_function("scrollY > 80")
                    # Interrupt the in-flight follow, then refresh the same job.
                    page.mouse.move(width // 2, 300)
                    page.mouse.wheel(0, -420)
                    wait_for_scroll_idle()
                    stopped_at = page.evaluate("scrollY")
                    self.assertGreater(row(16).bounding_box()["y"], 400)
                    posts[16]["status"] = "publishing"
                    refresh()
                    expect(row(16).get_by_text("Publishing", exact=True)).to_be_visible()
                    self.assertLessEqual(abs(page.evaluate("scrollY") - stopped_at), 2)
                    posts[16].update(status="published", publishedAt=now.isoformat())
                    posts[22]["status"] = "publishing"
                    refresh()
                    page.wait_for_function("y => scrollY > y + 60", arg=stopped_at)
                    wait_for_scroll_idle()
                    self.assertLessEqual(row(22).bounding_box()["y"], 405)
                    self.assertGreater(row(22).bounding_box()["y"], 64)
                    self.assertAlmostEqual(page.locator("header.sticky").bounding_box()["y"], 0, delta=1)
                    # A new target above the viewport must not pull the user back up.
                    posts[22]["status"] = "published"
                    posts[1]["status"] = "preparing"
                    before = page.evaluate("scrollY")
                    refresh()
                    expect(row(1).get_by_text("Preparing media", exact=True)).to_be_visible()
                    self.assertFalse(page.evaluate("document.documentElement.classList.contains('lenis-scrolling')"))
                    # Removing one completed row can trigger native scroll anchoring.
                    self.assertLessEqual(abs(page.evaluate("scrollY") - before), row(1).bounding_box()["height"] + 12)
                    self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
                    page.close()
            browser.close()

    def exercise(self, width):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page(viewport={"width": width, "height": 850}, ignore_https_errors=True)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            lan = Path(".poster/sni.caddy").read_text().split()[1]
            page.goto(URL if width >= 768 else f"https://{lan}:38467")
            page.get_by_label("Dashboard password").fill(Path(".poster/dashboard-password.txt").read_text().strip())
            page.get_by_role("button", name="Sign in", exact=True).click()
            expect(page.get_by_role("heading", name="Publishing queue")).to_be_visible()
            state = {"accounts": [{"id": "123", "username": "preview", "status": "connected"}],
                     "tracks": [{"id": "song", "title": "Fixture track", "artist": "Artist", "saved": True}], "posts": []}
            assets, submitted = {}, []
            def fake(route):
                path = route.request.url.split("/api/")[1].split("?")[0]
                if path == "state":
                    result = state
                elif path == "media":
                    num = len(assets) + 1
                    result = {"id": str(num), "kind": "image", "name": f"photo{num}.png"}
                    assets[str(num)] = result
                elif path.startswith("media/"):
                    route.fulfill(status=200, content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"/>')
                    return
                elif path == "batches":
                    batch = route.request.post_data_json
                    submitted.append(batch)
                    state["posts"] = [dict(row, id=str(i), reason="", status="scheduled", permalink=None, track=state["tracks"][0],
                                           items=[{"asset": assets[k]} for k in row["assets"]]) for i, row in enumerate(batch["rows"])]
                    result = {"id": batch["batchId"]}
                else:
                    route.abort()
                    return
                route.fulfill(status=200, json=result)
            page.route("**/api/**", fake)
            page.reload()
            page.get_by_role("button", name="Compose post").click()
            page.get_by_label("Add files").set_input_files([
                {"name": f"photo{i}.png", "mimeType": "image/png", "buffer": b"fixture"} for i in [1, 2]
            ])
            page.get_by_role("button", name="Move up photo2.png").click()
            page.get_by_label("Publish as").select_option("carousel")
            page.get_by_label("Batch caption").fill("Browser smoke test")
            page.get_by_label("Audio", exact=True).select_option("random")
            page.get_by_label("Timing").select_option("later")
            page.get_by_role("button", name="Review batch").click()
            expect(page.get_by_role("heading", name="Review batch")).to_be_visible()
            expect(page.get_by_label("Audio", exact=True)).to_have_value("song")
            page.get_by_role("button", name="Schedule batch").click()
            expect(page.get_by_text("Browser smoke test", exact=True).filter(visible=True)).to_be_visible()
            self.assertEqual(submitted[0]["rows"][0]["assets"], ["2", "1"])
            self.assertEqual(submitted[0]["accountId"], "123")
            if width < 768:
                page.get_by_role("button", name="Open navigation").click()
            page.get_by_role("button", name="Audio", exact=True).click()
            expect(page.get_by_role("heading", name="Audio library")).to_be_visible()
            self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            self.assertEqual(errors, [])
            browser.close()

    def test_mobile(self):
        self.exercise(390)

    def test_desktop(self):
        self.exercise(1280)


if __name__ == "__main__":
    unittest.main(verbosity=2)
