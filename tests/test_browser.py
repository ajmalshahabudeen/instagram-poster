"""Browser smoke test on the running dashboard. Publishing requests use local fixtures."""
import unittest
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

URL = "https://localhost:38467"


class DashboardBrowser(unittest.TestCase):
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
