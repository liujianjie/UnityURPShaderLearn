"""
Playwright automated audit for Docs/*.html interactive Shader / Three.js tutorials.
Checks:
  1. Zero console / page / WebGL errors
  2. Extracts visible known-params strip and each step's rendered plain text (with <details> expanded)
     for Orphan-Number Audit
  3. Checks desktop (1440px) and mobile (390px) horizontal overflow
  4. Optional full-page screenshot (--screenshot path.png)
"""
import argparse
import pathlib
import sys
from playwright.sync_api import sync_playwright


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit interactive HTML/Three.js tutorial page.")
    parser.add_argument("html_path", help="Path to HTML file (relative or absolute)")
    parser.add_argument("--screenshot", default=None, help="Optional PNG screenshot output path")
    parser.add_argument("--step-selector", default=".steps button", help="CSS selector for step tabs")
    parser.add_argument("--wait-ms", type=int, default=350, help="Initial settle wait in ms")
    args = parser.parse_args()

    html_file = pathlib.Path(args.html_path).resolve()
    if not html_file.exists():
        print(f"ERROR: file not found: {html_file}", file=sys.stderr)
        return 2

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 1440, "height": 960})
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_ERR: {msg.text}") if msg.type == "error" else None)

        page.goto(html_file.as_uri(), wait_until="load")
        page.wait_for_timeout(args.wait_ms)

        desktop_overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")

        # Known params bar if present
        params_loc = page.locator("#paramsBar")
        if params_loc.count() > 0:
            print("=== KNOWN PARAMS ===")
            print(params_loc.first.inner_text().strip())

        if args.screenshot:
            out_png = pathlib.Path(args.screenshot).resolve()
            out_png.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out_png), full_page=True)
            print(f"SCREENSHOT_SAVED: {out_png}")

        # Walk through step tabs if present, else dump main body text
        step_btns = page.locator(args.step_selector)
        step_count = step_btns.count()
        if step_count > 0:
            for idx in range(step_count):
                step_btns.nth(idx).click()
                page.wait_for_timeout(150)
                # Expand nested <details> in the right card/main area so hidden matrices are audited
                details = page.locator("details:not([open]) summary")
                for j in range(details.count()):
                    try:
                        details.nth(j).click(timeout=500)
                    except Exception:
                        pass
                text = ""
                for sel in (".card", "#derivSteps", "main"):
                    loc = page.locator(sel)
                    if loc.count() > 0:
                        text = loc.first.inner_text().strip()
                        break
                print(f"\n=== STEP {idx + 1} / {step_count} ===")
                print(text)
        else:
            print("\n=== PAGE TEXT ===")
            print(page.locator("main").inner_text().strip() if page.locator("main").count() > 0 else page.locator("body").inner_text().strip())

        # Mobile viewport overflow check
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(150)
        mobile_overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")

        browser.close()

    print("\n=== AUDIT SUMMARY ===")
    print(f"ERRORS           : {len(errors)} {errors}")
    print(f"DESKTOP_OVERFLOW : {desktop_overflow}")
    print(f"MOBILE_OVERFLOW  : {mobile_overflow}")

    return 1 if (errors or desktop_overflow or mobile_overflow) else 0


if __name__ == "__main__":
    raise SystemExit(main())
