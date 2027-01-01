"""
Playwright + static automated audit for Docs/*.html interactive Shader / Three.js tutorials.
Checks:
  1. Zero console / page / WebGL errors
  2. Desktop (1440px) and mobile (390px) horizontal overflow across every step
  3. Palette & contract gate (unless --legacy-palette):
       - Must include tutorial-theme.css
       - No banned legacy dirty yellow/teal/neon hex literals in HTML or local JS
  4. Loop-index consistency: flags visible `it=0` / `it = 0` when `for (int it = 1` is shown
  5. Extracts visible known-params strip and each step's rendered plain text
  6. Optional screenshots: --screenshot path.png, --shot-dir dir (saves compact JPEGs per step)
"""
import argparse
import pathlib
import re
import sys
from playwright.sync_api import sync_playwright

BANNED_COLORS = {
    "#f4f1e6", "#f4f0e4", "#fdfcf7", "#fdfbf3", "#ece8da", "#f3efe2", "#f8f6ee",
    "#1d5d4d", "#216150", "#162e28", "#18342d", "#50665e", "#52685f",
    "#0b1e23", "#061317", "#0f262c", "#0f1d22", "#08171b", "#071619", "#07161b",
    "#16373f", "#18363c", "#1f4148", "#21444a", "#4ee6b8",
    "0x4ee6b8", "0x152b31", "0x0c1921", "0x2e646e", "0x1b3d44",
}
SKIP_ASSET_NAMES = {"three-shadowlab.js", "three.min.js", "three.js"}


def scan_static_palette(html_file: pathlib.Path) -> list[str]:
    issues = []
    html_text = html_file.read_text(encoding="utf-8", errors="ignore")
    if "tutorial-theme.css" not in html_text:
        issues.append("MISSING_THEME: HTML does not reference shared assets/tutorial-theme.css")

    files_to_scan = [html_file]
    for m in re.finditer(r'(?:src|href)=["\']([^"\']+)["\']', html_text):
        ref = m.group(1).split("?", 1)[0].split("#", 1)[0]
        if ref.startswith(("http://", "https://", "data:")):
            continue
        if not ref.endswith((".js", ".css")):
            continue
        p = (html_file.parent / ref).resolve()
        if p.exists() and p.name not in SKIP_ASSET_NAMES and p.name != "tutorial-theme.css":
            files_to_scan.append(p)

    for f in files_to_scan:
        txt = f.read_text(encoding="utf-8", errors="ignore").lower()
        found = sorted(c for c in BANNED_COLORS if re.search(rf'(?<![0-9a-f]){re.escape(c)}(?![0-9a-f])', txt))
        if found:
            issues.append(f"BANNED_COLOR in {f.name}: {', '.join(found[:12])}" + (f" (+{len(found)-12})" if len(found) > 12 else ""))
    return issues


FORBIDDEN_HEADING_RE = re.compile(
    r"(迁移到\s*URP|核心避坑|动手验证|手动配置|操作清单|配置步骤|迁移坑)",
    re.IGNORECASE,
)
BUILTIN_CODE_PATTERNS = (
    "CGPROGRAM",
    "ForwardBase",
    "UNITY_LIGHT_ATTENUATION",
    "UNITY_LIGHTMODEL_AMBIENT",
    "SHADOW_CASTER_FRAGMENT",
    "V2F_SHADOW_CASTER",
    "Lighting.cginc",
    "AutoLight.cginc",
    "tex2D(",
)
PREREQ_TERMS = ("fov", "aspect", "lineardepth", "normalize", "nearclipplane", "tan(", "forward")
JUMP_WORDS_RE = re.compile(r"(显然可得|直接可得|不难看出|由此可知|显而易见|自然得到|易证|易得|显然)")


def scan_teaching_contract(html_file: pathlib.Path, allow_migration: bool = False, allow_builtin: bool = False) -> tuple[list[str], list[str]]:
    """Mechanical guardrails for teaching quality (prevents repeating known regressions)."""
    errs: list[str] = []
    warns: list[str] = []
    raw = html_file.read_text(encoding="utf-8", errors="ignore")
    low = raw.lower()

    # 1. Strip script/style to inspect visible HTML markup
    body_only = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", raw, flags=re.IGNORECASE | re.DOTALL)

    # 1b. Block Built-in shader code/macros in visible HTML and local tutorial JS unless explicitly allowed
    if not allow_builtin:
        js_sources = [body_only]
        for m in re.finditer(r'src=["\']([^"\']+)["\']', raw):
            ref = m.group(1).split("?", 1)[0].split("#", 1)[0]
            if ref.startswith(("http://", "https://", "data:")) or not ref.endswith(".js"):
                continue
            p = (html_file.parent / ref).resolve()
            if p.exists() and p.name not in SKIP_ASSET_NAMES:
                js_sources.append(p.read_text(encoding="utf-8", errors="ignore"))
        merged_src = "\n".join(js_sources)
        hit_builtin = [tok for tok in BUILTIN_CODE_PATTERNS if tok in merged_src]
        if hit_builtin:
            errs.append(
                f"BUILTIN_CODE_FORBIDDEN: found Built-in shader token(s) {', '.join(hit_builtin)} — keep tutorials pure URP 14 (use --allow-builtin only if explicitly requested)"
            )

    if not allow_migration:
        for m in re.finditer(r"<h[1-4]\b[^>]*>(.*?)</h[1-4]>", body_only, flags=re.IGNORECASE | re.DOTALL):
            heading_txt = re.sub(r"<[^>]+>", "", m.group(1)).strip()
            if FORBIDDEN_HEADING_RE.search(heading_txt):
                errs.append(f"FORBIDDEN_ENGINEERING_HEADING: `{heading_txt}` — keep migration/editor checklists in .md, not HTML (use --allow-migration only if requested)")

    # 2. Require collapsible prerequisite glossary when >= 3 basic 3D camera/vector terms appear
    hit_terms = [t for t in PREREQ_TERMS if t in low]
    if len(hit_terms) >= 3:
        has_details = "<details" in low
        has_glossary_kw = any(k in body_only for k in ("扩展阅读", "前置词典", "前置名词", "名词词典"))
        if not (has_details and has_glossary_kw):
            errs.append(
                f"MISSING_PREREQ_GLOSSARY: uses {len(hit_terms)} 3D terms ({', '.join(hit_terms[:6])}) without a collapsible <details> 扩展阅读/前置词典"
            )

    # 3. Math derivation cards must link to real source files + line numbers
    if "deriv-item" in body_only:
        has_code_ref = bool(re.search(r"(\.cs|\.shader|\.hlsl)[^<\n]{0,40}L\d+", body_only)) or ("di-code" in body_only)
        if not has_code_ref:
            errs.append("DERIV_MISSING_CODE_LINK: found .deriv-item math cards without source file + line-number references (e.g. Foo.cs · L65)")

    # 4. Warn if a static .lab (without a stepper) packs too many sliders/controls/diagrams
    lab_matches = list(re.finditer(r'class=["\'](?:[^"\']*\s)?lab(?:\s[^"\']*)?["\']', body_only))
    for idx, m in enumerate(lab_matches, start=1):
        end = lab_matches[idx].start() if idx < len(lab_matches) else min(len(body_only), m.start() + 9000)
        chunk = body_only[m.start():end]
        # Stop at the next closing </section> or next prose heading so sibling <details> SVGs aren't counted
        stop_pos = len(chunk)
        for marker in ('</section>', 'class="prose"', 'class="dict"'):
            pos = chunk.find(marker, 20)
            if pos != -1 and pos < stop_pos:
                stop_pos = pos
        chunk = chunk[:stop_pos]
        n_ranges = len(re.findall(r'type=["\']range["\']', chunk))
        if n_ranges > 4:
            warns.append(f"TOO_MANY_SLIDERS_IN_LAB #{idx}: {n_ranges} range sliders in one lab (prefer 1-2 per lab)")
        has_stepper = any(k in chunk for k in ('role="tablist"', "nm-stepper", "step-guide"))
        if not has_stepper:
            n_visuals = len(re.findall(r"<(?:svg|canvas)\b", chunk, flags=re.IGNORECASE))
            n_groups = len(re.findall(r'class="[^"]*\bbtn-group\b[^"]*"|role=["\']group["\']', chunk))
            # Avoid double-counting btn-group that also carries role="group"
            n_groups -= len(re.findall(r'class="[^"]*\bbtn-group\b[^"]*"[^>]*role=["\']group["\']|role=["\']group["\'][^>]*class="[^"]*\bbtn-group\b[^"]*"', chunk))
            if n_visuals > 3 or (n_ranges + n_groups) > 4:
                warns.append(
                    f"COGNITIVE_OVERLOAD_IN_LAB #{idx}: static lab has {n_visuals} visuals and {n_ranges + n_groups} control groups (split into a stepper or separate labs)"
                )

    # 5. Warn on wall-of-text <li> items (> 120 visible chars)
    for idx, m in enumerate(re.finditer(r"<li\b[^>]*>(.*?)</li>", body_only, flags=re.IGNORECASE | re.DOTALL), start=1):
        li_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m.group(1))).strip()
        if len(li_txt) > 120:
            warns.append(
                f"WALL_OF_TEXT_IN_LIST #{idx}: <li> has {len(li_txt)} chars (split into short cards or a diagram)"
            )

    # 6. Warn when a 3D spatial topic omits the offline Three.js 3D viewport
    spatial_terms = ("观察空间", "背面外扩", "世界空间", "视锥", "法线", "depthnormals", "billboard")
    spatial_hits = [t for t in spatial_terms if t in body_only.lower()]
    if len(spatial_hits) >= 3 and "three-shadowlab.js" not in raw:
        warns.append(
            f"MISSING_3D_VIEWPORT: page references 3D concepts ({', '.join(spatial_hits[:5])}) without loading assets/three-shadowlab.js"
        )

    # 7. Warn on hand-waving jump words in visible text
    plain_body = re.sub(r"<[^>]+>", " ", body_only)
    jump_hits = sorted(set(JUMP_WORDS_RE.findall(plain_body)))
    if jump_hits:
        warns.append(f"JUMP_WORDS_FOUND: {', '.join(jump_hits)} — replace with explicit derivation steps/reasons")

    # 8. Hard gate: 3D pages using three-shadowlab.js must retain principle/code-trace content
    if "three-shadowlab.js" in raw:
        combined = [raw]
        for m in re.finditer(r'src=["\']([^"\']+)["\']', raw):
            ref = m.group(1).split("?", 1)[0].split("#", 1)[0]
            if ref.startswith(("http://", "https://", "data:")) or not ref.endswith(".js"):
                continue
            p = (html_file.parent / ref).resolve()
            if p.exists() and p.name not in SKIP_ASSET_NAMES:
                combined.append(p.read_text(encoding="utf-8", errors="ignore"))
        merged = "\n".join(combined)
        has_trace_ref = bool(re.search(r"(?:\bL\d+\b|\.shader\b|\.hlsl\b|\.cs\b|code-trace|di-code)", merged))
        has_principle_box = bool(re.search(r"(?:deep-dive|deriv-item|code-trace|derivSteps|<details\b)", merged, flags=re.IGNORECASE))
        if not (has_trace_ref and has_principle_box):
            errs.append(
                "THREE_D_MISSING_PRINCIPLE_TRACE: loads three-shadowlab.js but lacks principle drawer/derivation container and/or source line-number trace (L<n>/.shader/.hlsl/.cs/code-trace)"
            )

    return errs, warns


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit interactive HTML/Three.js tutorial page.")
    parser.add_argument("html_path", help="Path to HTML file (relative or absolute)")
    parser.add_argument("--screenshot", default=None, help="Optional full-page PNG screenshot output path")
    parser.add_argument("--shot-dir", default=None, help="Optional directory to save compact per-step JPEGs")
    parser.add_argument("--text-out", default=None, help="Optional file path to save extracted visible text")
    parser.add_argument("--step-selector", default=None, help="CSS selector for step tabs (auto-detects .steps button, [data-w3dstep], .stage-tabs button when omitted)")
    parser.add_argument("--wait-ms", type=int, default=350, help="Initial settle wait in ms")
    parser.add_argument("--legacy-palette", action="store_true", help="Skip theme/palette checks for untouched legacy pages")
    parser.add_argument("--allow-migration", action="store_true", help="Allow URP migration/editor checklist headings when explicitly requested")
    parser.add_argument("--allow-builtin", action="store_true", help="Allow Built-in shader code/macros when explicitly requested")
    parser.add_argument("--quiet-text", action="store_true", help="Omit full extracted step text from stdout")
    parser.add_argument("--smoke-interact", action="store_true", help="Click visible lab buttons and nudge range/checkbox inputs to verify zero runtime errors and live DOM/canvas updates")
    args = parser.parse_args()

    html_file = pathlib.Path(args.html_path).resolve()
    if not html_file.exists():
        print(f"ERROR: file not found: {html_file}", file=sys.stderr)
        return 2

    errors = []
    warnings = []
    if not args.legacy_palette:
        errors.extend(scan_static_palette(html_file))
        t_errs, t_warns = scan_teaching_contract(html_file, allow_migration=args.allow_migration, allow_builtin=args.allow_builtin)
        errors.extend(t_errs)
        warnings.extend(t_warns)

    out_lines = []
    desktop_overflow_steps = []
    mobile_overflow_steps = []

    shot_dir = pathlib.Path(args.shot_dir).resolve() if args.shot_dir else None
    if shot_dir:
        shot_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 1440, "height": 960})
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_ERR: {msg.text}") if msg.type == "error" else None)

        page.goto(html_file.as_uri(), wait_until="load")
        page.wait_for_timeout(args.wait_ms)

        params_loc = page.locator("#paramsBar")
        if params_loc.count() > 0:
            out_lines.append("=== KNOWN PARAMS ===")
            out_lines.append(params_loc.first.inner_text().strip())

        if args.screenshot:
            out_png = pathlib.Path(args.screenshot).resolve()
            out_png.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out_png), full_page=True)
            print(f"SCREENSHOT_SAVED: {out_png}")

        if shot_dir:
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(120)
            page.screenshot(path=str(shot_dir / "hero-top.jpg"), type="jpeg", quality=82)

        step_btns = None
        step_count = 0
        if args.step_selector:
            step_btns = page.locator(args.step_selector)
            step_count = step_btns.count()
        else:
            for cand in (".steps button", "[data-w3dstep]", ".stage-tabs button"):
                loc = page.locator(cand)
                if loc.count() > 0:
                    step_btns = loc
                    step_count = loc.count()
                    break

        if step_btns is not None and step_count > 0:
            for idx in range(step_count):
                step_btns.nth(idx).click()
                page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                page.wait_for_timeout(160)
                if page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"):
                    desktop_overflow_steps.append(idx + 1)

                text = ""
                for sel in (".card", "#stage-3d", "#derivSteps", "main"):
                    loc = page.locator(sel)
                    if loc.count() > 0:
                        text = loc.first.inner_text().strip()
                        break

                if re.search(r"for\s*\(\s*(?:int\s+)?it\s*=\s*1\b", text) and re.search(r"\bit\s*=\s*0\b", text):
                    errors.append(f"LOOP_INDEX_MISMATCH on step {idx + 1}: shows `for (... it = 1)` alongside `it = 0`")

                out_lines.append(f"\n=== STEP {idx + 1} / {step_count} (DEFAULT VISIBLE) ===")
                out_lines.append(text)

                if shot_dir:
                    card_loc = page.locator(".card")
                    stage_loc = page.locator(".stage-shell")
                    if card_loc.count() > 0:
                        page.evaluate("const d=document.getElementById('stepsDock'); if(d){d.dataset._pos=d.style.position; d.style.position='static';}")
                        card_loc.first.screenshot(path=str(shot_dir / f"step-{idx + 1:02d}.jpg"), type="jpeg", quality=80)
                        page.evaluate("const d=document.getElementById('stepsDock'); if(d){d.style.position=d.dataset._pos||''; delete d.dataset._pos;}")
                    elif stage_loc.count() > 0:
                        stage_loc.first.scroll_into_view_if_needed(timeout=1500)
                        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                        page.wait_for_timeout(140)
                        stage_loc.first.screenshot(path=str(shot_dir / f"step-{idx + 1:02d}-stage.jpg"), type="jpeg", quality=80)
                        deep_loc = page.locator("details.deep-dive")
                        if deep_loc.count() > 0:
                            page.evaluate("document.querySelectorAll('details.deep-dive').forEach(d => { d.open = true; });")
                            deep_loc.first.scroll_into_view_if_needed(timeout=1500)
                            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                            page.wait_for_timeout(140)
                            deep_loc.first.screenshot(path=str(shot_dir / f"step-{idx + 1:02d}-deep.jpg"), type="jpeg", quality=80)

            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(140)
            for idx in range(step_count):
                step_btns.nth(idx).click()
                page.wait_for_timeout(120)
                if page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"):
                    mobile_overflow_steps.append(idx + 1)
        else:
            if page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"):
                desktop_overflow_steps.append(1)
            text = page.locator("main").inner_text().strip() if page.locator("main").count() > 0 else page.locator("body").inner_text().strip()
            if re.search(r"for\s*\(\s*(?:int\s+)?it\s*=\s*1\b", text) and re.search(r"\bit\s*=\s*0\b", text):
                errors.append("LOOP_INDEX_MISMATCH on continuous page: shows `for (... it = 1)` alongside `it = 0`")
            out_lines.append("\n=== PAGE TEXT ===")
            out_lines.append(text)
            if shot_dir:
                labs = page.locator(".lab")
                lab_count = min(labs.count(), 6)
                for l_idx in range(lab_count):
                    try:
                        labs.nth(l_idx).scroll_into_view_if_needed(timeout=1500)
                        page.wait_for_timeout(120)
                        labs.nth(l_idx).screenshot(path=str(shot_dir / f"lab-{l_idx + 1:02d}.jpg"), type="jpeg", quality=80)
                    except Exception:
                        pass
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(140)
            if page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"):
                mobile_overflow_steps.append(1)

        interact_summary = "SKIPPED"
        if args.smoke_interact:
            page.set_viewport_size({"width": 1440, "height": 960})
            page.wait_for_timeout(120)
            snap_js = """() => {
                const txt = (document.querySelector('main') || document.body).innerText;
                let sig = txt.length + ':' + txt.slice(0, 200) + ':' + txt.slice(-200);
                document.querySelectorAll('output').forEach(o => { sig += '|' + o.textContent; });
                document.querySelectorAll('canvas').forEach(c => {
                    try {
                        const ctx = c.getContext('2d');
                        if (ctx && c.width > 0 && c.height > 0) {
                            const d = ctx.getImageData(Math.floor(c.width/2), Math.floor(c.height/2), 1, 1).data;
                            const d2 = ctx.getImageData(Math.floor(c.width/4), Math.floor(c.height*0.75), 1, 1).data;
                            sig += `|${d[0]},${d[1]},${d[2]},${d2[0]},${d2[1]},${d2[2]}`;
                        }
                    } catch (e) {}
                });
                return sig;
            }"""
            clicked = 0
            changed = 0
            labs = page.locator(".lab, .stage-panel, .deep-dive")
            for li in range(labs.count()):
                lab = labs.nth(li)
                btns = lab.locator("button:visible")
                for bi in range(min(btns.count(), 4)):
                    b = btns.nth(bi)
                    before = page.evaluate(snap_js)
                    try:
                        b.click(timeout=1200)
                        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                        page.wait_for_timeout(80)
                        clicked += 1
                        if page.evaluate(snap_js) != before:
                            changed += 1
                    except Exception:
                        pass
                rng = lab.locator("input[type='range']:visible")
                if rng.count() > 0:
                    before = page.evaluate(snap_js)
                    try:
                        rng.first.evaluate("""el => {
                            const mn = parseFloat(el.min || '0'), mx = parseFloat(el.max || '100'), cur = parseFloat(el.value || '0');
                            el.value = String(Math.abs(cur - mx) > Math.abs(cur - mn) ? (cur + mx) / 2 : (cur + mn) / 2);
                            el.dispatchEvent(new Event('input', { bubbles: true }));
                        }""")
                        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                        page.wait_for_timeout(80)
                        clicked += 1
                        if page.evaluate(snap_js) != before:
                            changed += 1
                    except Exception:
                        pass
            interact_summary = f"PASS (actions={clicked}, changed={changed})"
            if clicked > 0 and changed == 0:
                warnings.append("INTERACT_NO_EFFECT: clicked buttons/sliders in interactive containers but detected zero text/canvas changes")

        browser.close()

    full_text = "\n".join(out_lines)
    if args.text_out:
        tf = pathlib.Path(args.text_out).resolve()
        tf.parent.mkdir(parents=True, exist_ok=True)
        tf.write_text(full_text, encoding="utf-8")
        print(f"TEXT_SAVED: {tf}")
    elif not args.quiet_text:
        print(full_text)

    if shot_dir:
        print(f"SHOTS_SAVED: {shot_dir}")

    print("\n=== AUDIT SUMMARY ===")
    print(f"ERRORS           : {len(errors)} {errors}")
    print(f"WARNINGS         : {len(warnings)} {warnings}")
    print(f"DESKTOP_OVERFLOW : {bool(desktop_overflow_steps)} {desktop_overflow_steps}")
    print(f"MOBILE_OVERFLOW  : {bool(mobile_overflow_steps)} {mobile_overflow_steps}")
    print(f"INTERACT_CHECK   : {interact_summary}")

    return 1 if (errors or desktop_overflow_steps or mobile_overflow_steps) else 0


if __name__ == "__main__":
    raise SystemExit(main())
