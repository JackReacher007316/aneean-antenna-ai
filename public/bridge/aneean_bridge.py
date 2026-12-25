#!/usr/bin/env python3
"""
NOVAA Local MATLAB + CST Studio Bridge Agent (v1.3)
====================================================
Runs on the PC where MATLAB and CST Studio Suite are installed.
Exposes a local JSON HTTP server at http://127.0.0.1:8765 so the NOVAA
website can connect DIRECTLY to your real MATLAB and CST applications
and bring back real solver results and real MATLAB figure images.

Usage:
    python aneean_bridge.py                 (default port 8765)
    python aneean_bridge.py --port 8765
    python aneean_bridge.py --selftest      (only DETECTS MATLAB/CST on this PC and prints a report, then exits)

Optional extras for best experience:
    MATLAB Engine API for Python: run <MATLAB>/extern/engines/python/setup.py install
                                  (optional; falls back to `matlab -batch` automatically)
    CST via COM (Windows):        pip install pywin32  (or MATLAB's actxserver fallback works too!)

    MATLAB support: the LATEST releases (R2025b / R2025a / R2024b ...) and every
    older release. If several MATLAB versions are installed on this PC, the
    NEWEST one is chosen automatically. R2013b+ runs via `matlab -batch`;
    even older installs use an automatic legacy (-nodesktop -r) fallback.
"""
import base64
import glob
import http.server
import io
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
from datetime import datetime

PORT = 8765
BRIDGE_VERSION = "1.3.0"
JOBS_ROOT = os.path.join(os.path.expanduser("~"), "novaa_jobs")
os.makedirs(JOBS_ROOT, exist_ok=True)

MATLAB_EXE = None
MATLAB_VER = None
MATLAB_ENGINE = None
CST_APP = None          # COM CSTStudio.Application object
CST_DE = None           # cst.interface DesignEnvironment object
CST_PRJ = None          # last CST project handle
LOCK = threading.RLock()


# ---------------------------------------------------------------------------
# Discovery of MATLAB and CST Studio Suite on this PC
# ---------------------------------------------------------------------------
def _parse_release(tag):
    """Parse a MATLAB release tag like 'R2024b' -> (2024, 2). 'a' -> 1, 'b' -> 2; else None."""
    if not tag:
        return None
    found = re.findall(r"[Rr](\d{4})([abAB])", str(tag))
    if not found:
        return None
    year, letter = found[-1]
    return (int(year), 1 if letter.lower() == "a" else 2)


def _release_of_path(path):
    rel = _parse_release(path)
    if not rel:
        return None
    return "R%d%s" % (rel[0], "a" if rel[1] == 1 else "b")


def find_matlab_exe():
    global MATLAB_EXE
    if MATLAB_EXE and os.path.isfile(MATLAB_EXE):
        return MATLAB_EXE
    candidates = []
    which = shutil.which("matlab") or shutil.which("matlab.exe")
    if which:
        candidates.append(which)
    env_root = os.environ.get("MATLAB_ROOT")
    if env_root:
        for pat in ("bin/matlab*", "*/bin/matlab*", "*/*/bin/matlab*"):
            candidates.extend(glob.glob(os.path.join(env_root, pat)))
    for pattern in [
        r"C:\Program Files\MATLAB\R*\bin\matlab.exe",
        r"C:\Program Files\MATLAB\*\bin\matlab.exe",
        r"C:\Program Files (x86)\MATLAB\R*\bin\matlab.exe",
        r"C:\Program Files (x86)\MATLAB\*\bin\matlab.exe",
        r"C:\MATLAB\R*\bin\matlab.exe",
        r"C:\MATLAB\*\bin\matlab.exe",
        r"D:\Program Files\MATLAB\R*\bin\matlab.exe",
        r"D:\Program Files\MATLAB\*\bin\matlab.exe",
        r"D:\MATLAB\R*\bin\matlab.exe",
        r"D:\MATLAB\*\bin\matlab.exe",
        r"E:\Program Files\MATLAB\R*\bin\matlab.exe",
        r"E:\MATLAB\R*\bin\matlab.exe",
        "/usr/local/MATLAB/R*/bin/matlab",
        "/usr/local/MATLAB/*/bin/matlab",
        "/opt/MATLAB/R*/bin/matlab",
        "/opt/MATLAB/*/bin/matlab",
        "/opt/matlab/R*/bin/matlab",
        "/opt/matlab/*/bin/matlab",
        "/Applications/MATLAB_R*.app/Contents/MacOS/matlab",
        "/Applications/MATLAB_*.app/Contents/MacOS/matlab",
        "/Applications/MATLAB_*.app/bin/matlab",
    ]:
        candidates.extend(glob.glob(pattern))
    uniq = [c for c in dict.fromkeys(candidates) if c and os.path.isfile(c)]
    if not uniq:
        return None
    # Latest MATLAB first: sort by parsed release (R2025b > R2024b > R2024a ...), then by path.
    uniq.sort(key=lambda pth: (_parse_release(pth) or (0, 0), pth), reverse=True)
    MATLAB_EXE = uniq[0]
    return MATLAB_EXE


def find_cst_python_lib_dirs():
    dirs = []
    patterns = [
        r"C:\Program Files\CST Studio Suite*\AMD64\python_cst_libraries",
        r"C:\Program Files\SIMULIA*\*\python_cst_libraries",
        r"C:\Program Files\Dassault Systemes\*\AMD64\python_cst_libraries",
        r"D:\CST Studio Suite*\AMD64\python_cst_libraries",
        r"C:\Program Files\CST Studio Suite*\\CST Studio Suite\AMD64\python_cst_libraries",
    ]
    for p in patterns:
        dirs.extend(glob.glob(p))
    for p in sorted(set(dirs), reverse=True):
        if p not in sys.path and os.path.isdir(p):
            sys.path.insert(0, p)
    return dirs


def find_cst_install_info():
    lib_dirs = find_cst_python_lib_dirs()
    exe_candidates = []
    for pat in [
        r"C:\Program Files\CST Studio Suite*\CST DESIGN ENVIRONMENT.exe",
        r"C:\Program Files\SIMULIA\*\CST DESIGN ENVIRONMENT.exe",
        r"C:\Program Files\CST Studio Suite*\CST Studio Suite\AMD64\*.exe",
    ]:
        exe_candidates.extend(glob.glob(pat))
    exe_candidates = sorted(set(exe_candidates), reverse=True)

    # Try COM detection quickly without launching long process
    com_available = False
    try:
        import win32com.client  # noqa: F401
        # Check registry ProgID via winreg
        try:
            import winreg
            k = winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, "CSTStudio.Application")
            winreg.CloseKey(k)
            com_available = True
        except Exception:
            com_available = False
    except Exception:
        com_available = False

    has_interface = False
    try:
        from cst.interface import DesignEnvironment  # noqa: F401
        has_interface = True
    except Exception:
        has_interface = False

    return {
        "comAvailable": com_available,
        "cstInterfaceAvailable": has_interface,
        "pythonLibDirs": lib_dirs,
        "cstExe": exe_candidates[0] if exe_candidates else None,
        "installed": bool(com_available or has_interface or exe_candidates or CST_APP is not None or CST_DE is not None),
    }


def matlab_info():
    exe = find_matlab_exe()
    engine_avail = False
    try:
        import matlab.engine  # noqa: F401
        engine_avail = True
    except Exception:
        pass
    return {
        "installed": bool(exe),
        "exe": exe,
        "engineApiAvailable": engine_avail,
        "engineConnected": MATLAB_ENGINE is not None,
        "version": MATLAB_VER or _release_of_path(exe),
        "detectedRelease": _release_of_path(exe),
    }


# ---------------------------------------------------------------------------
# MATLAB execution (persistent MATLAB Engine preferred; matlab -batch fallback)
# ---------------------------------------------------------------------------
def connect_matlab():
    global MATLAB_ENGINE, MATLAB_VER
    with LOCK:
        exe = find_matlab_exe()
        if not exe:
            raise RuntimeError("MATLAB executable was not found on this PC. Set MATLAB_ROOT environment variable or add <MATLAB>/bin to PATH.")
        # Try persistent engine first
        try:
            import matlab.engine  # type: ignore
            if MATLAB_ENGINE is None:
                MATLAB_ENGINE = matlab.engine.start_matlab()
            out = io.StringIO()
            err = io.StringIO()
            # matlab.engine stdout redirect param is stdout=..., stderr=...
            try:
                MATLAB_ENGINE.eval("v = version;", nargout=0, stdout=out, stderr=err)
            except TypeError:
                MATLAB_ENGINE.eval("disp(version)", nargout=0)
            MATLAB_VER = str(MATLAB_ENGINE.eval("version", nargout=1)).strip()
            try:
                rel = str(MATLAB_ENGINE.eval("version('-release')", nargout=1)).strip()
                if rel:
                    MATLAB_VER = rel if rel.upper().startswith("R") else "R" + rel
            except Exception:
                pass
            return {"ok": True, "real": True, "method": "MATLAB Engine API (live persistent session)", "version": MATLAB_VER, "release": _release_of_path(exe), "exe": exe}
        except Exception as eng_err:
            # Fallback to real MATLAB CLI execution (works with any Python version!)
            rel = _parse_release(exe)
            use_batch = not (rel and (rel[0] < 2013 or (rel[0] == 2013 and rel[1] == 1)))
            attempts = []
            if use_batch:
                attempts.append(([exe, "-batch", "disp(version)"], "MATLAB CLI (-batch) real solver"))
            attempts.append(([exe, "-nodesktop", "-nosplash", "-r", "disp(version); exit;"], "MATLAB CLI (-nodesktop -r) real solver"))
            last_out = ""
            for cmd, method in attempts:
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180, cwd=JOBS_ROOT)
                last_out = (proc.stdout or "") + (proc.stderr or "")
                if proc.returncode == 0:
                    m = re.search(r"R\d{4}[ab]", last_out) or re.search(r"(\d+\.\d+\.\d+\.\d+)", last_out)
                    MATLAB_VER = m.group(0) if m else last_out.strip().splitlines()[-1][:80]
                    return {
                        "ok": True, "real": True,
                        "method": method,
                        "version": MATLAB_VER, "release": _release_of_path(exe), "exe": exe,
                        "note": "Running via " + method + ". (Engine API unavailable for this Python version: " + str(eng_err)[:100] + ")",
                    }
            raise RuntimeError(f"MATLAB failed to start: {last_out[-1200:]}")


def wrap_matlab_export(user_code, job_dir):
    safe_dir = job_dir.replace("\\", "/")
    return (
        "try\n"
        + user_code
        + "\n"
        "catch NOVAA_ME\n"
        "  fprintf(2, 'NOVAA_MATLAB_ERROR: %s\\n', NOVAA_ME.message);\n"
        "end\n"
        "% NOVAA figure export\n"
        "novaa_figs_a = findall(0, 'Type', 'figure');\n"
        "try, novaa_figs_b = findall(0, '-isa', 'matlab.ui.Figure'); catch, novaa_figs_b = []; end\n"
        "novaa_all_figs = unique([novaa_figs_a(:); novaa_figs_b(:)]);\n"
        "% unique() sorts ascending by handle = creation order: EVERY figure the script created is exported, in order\n"
        "for novaa_i = 1:numel(novaa_all_figs)\n"
        "  try\n"
        "    novaa_fh = novaa_all_figs(novaa_i);\n"
        "    novaa_out = fullfile('" + safe_dir + "', sprintf('novaa_matlab_fig_%02d.png', novaa_i));\n"
        "    try, exportgraphics(novaa_fh, novaa_out, 'Resolution', 200); catch, saveas(novaa_fh, novaa_out); end\n"
        "  catch\n"
        "  end\n"
        "end\n"
        "fprintf('NOVAA_DONE_OK\\n');\n"
    )


def _run_matlab_cli(exe, script_path, job_dir, timeout_sec):
    """Run a .m script in real MATLAB; returns (stdout, stderr, method).

    R2013b and newer use `matlab -batch`. Older releases do not know -batch,
    so they use `-nodesktop -r "run(...); exit"`. If a -batch attempt fails
    instantly with an option error, the legacy form is retried automatically.
    """
    run_cmd = "run('" + script_path.replace("\\", "/") + "')"
    rel = _parse_release(exe)
    use_batch = not (rel and (rel[0] < 2013 or (rel[0] == 2013 and rel[1] == 1)))
    batch_cmd = [exe, "-batch", run_cmd]
    legacy_cmd = [exe, "-nodesktop", "-nosplash", "-r", run_cmd + "; exit;"]
    if use_batch:
        attempts = [(batch_cmd, "MATLAB CLI (-batch)"), (legacy_cmd, "MATLAB CLI (-nodesktop -r)")]
    else:
        attempts = [(legacy_cmd, "MATLAB CLI (-nodesktop -r)")]
    out_text, err_text, method_used = "", "", attempts[0][1]
    for idx, (cmd, method) in enumerate(attempts):
        method_used = method
        t_start = time.time()
        proc = subprocess.Popen(cmd, cwd=job_dir, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            o, e = proc.communicate(timeout=timeout_sec)
            timed_out = False
        except subprocess.TimeoutExpired:
            proc.kill()
            o, e = proc.communicate()
            timed_out = True
        out_text, err_text = o or "", e or ""
        if timed_out:
            err_text += "\nNOVAA_TIMEOUT: MATLAB exceeded %ds limit." % timeout_sec
            break
        if proc.returncode == 0:
            break
        joined = (out_text + " " + err_text).lower()
        fast_fail = (time.time() - t_start) < 20
        looks_unsupported = ("-batch" in joined) or ("unrecognized" in joined) or ("unknown option" in joined) or ("invalid option" in joined)
        if idx == 0 and len(attempts) > 1 and (looks_unsupported or fast_fail):
            continue
        break
    return out_text, err_text, method_used


def run_matlab(code, timeout_sec=240):
    global MATLAB_ENGINE, MATLAB_VER
    exe = find_matlab_exe()
    if not exe:
        raise RuntimeError("MATLAB not found on this PC. Connect MATLAB first.")
    job_dir = os.path.join(JOBS_ROOT, "matlab_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    os.makedirs(job_dir, exist_ok=True)
    wrapped = wrap_matlab_export(code, job_dir)
    script_path = os.path.join(job_dir, "novaa_script.m")
    with open(script_path, "w", encoding="utf-8") as f:
        f.write(wrapped)

    t0 = time.time()
    out_text = ""
    err_text = ""
    method_used = ""

    used_engine = False
    with LOCK:
        if MATLAB_ENGINE is not None:
            try:
                sout, serr = io.StringIO(), io.StringIO()
                run_line = "cd('" + job_dir.replace("\\", "/") + "'); run('novaa_script.m');"
                try:
                    MATLAB_ENGINE.eval(run_line, nargout=0, stdout=sout, stderr=serr)
                except TypeError:
                    MATLAB_ENGINE.eval(run_line, nargout=0)
                out_text, err_text = sout.getvalue(), serr.getvalue()
                method_used = "MATLAB Engine API (persistent)"
                used_engine = True
            except Exception as e:
                out_text += f"\n[Engine session ended: {e}] Falling back to matlab -batch.\n"
                MATLAB_ENGINE = None

    if not used_engine:
        # Real MATLAB execution (-batch on R2013b+, legacy -r fallback on older releases)
        cli_out, cli_err, method_used = _run_matlab_cli(exe, script_path, job_dir, timeout_sec)
        out_text += cli_out or ""
        err_text += cli_err or ""

    images = []
    png_files = sorted(glob.glob(os.path.join(job_dir, "novaa_matlab_fig_*.png")))
    for pf in png_files[:12]:
        try:
            with open(pf, "rb") as pfh:
                images.append("data:image/png;base64," + base64.b64encode(pfh.read()).decode("ascii"))
        except Exception:
            pass

    duration = round(time.time() - t0, 2)
    ok = "NOVAA_MATLAB_ERROR" not in (out_text + err_text)
    if err_text.strip():
        out_text += "\n--- stderr ---\n" + err_text.strip()

    return {
        "ok": ok, "real": True, "method": method_used,
        "output": out_text.strip() or "MATLAB finished (no text output).",
        "images": images, "imageCount": len(images),
        "jobDir": job_dir, "durationSec": duration,
    }


# ---------------------------------------------------------------------------
# CST Studio Suite real control (COM / cst.interface / MATLAB actxserver fallback)
# ---------------------------------------------------------------------------
def connect_cst_com():
    global CST_APP
    import win32com.client  # type: ignore
    if CST_APP is None:
        CST_APP = win32com.client.Dispatch("CSTStudio.Application")
    try:
        CST_APP.Visible = True
    except Exception:
        pass
    return CST_APP


def connect_cst_interface():
    global CST_DE
    find_cst_python_lib_dirs()
    from cst.interface import DesignEnvironment  # type: ignore
    if CST_DE is None:
        CST_DE = DesignEnvironment.new()
    return CST_DE


def connect_cst():
    with LOCK:
        # 1) COM (Windows, persistent visible CST Studio Suite)
        try:
            app = connect_cst_com()
            ver = ""
            for attr in ("FullVersion", "Version"):
                try:
                    v = getattr(app, attr)
                    ver = str(v() if callable(v) else v)
                    break
                except Exception:
                    continue
            return {"ok": True, "real": True, "method": "CST COM (CSTStudio.Application)", "version": ver or "CST Studio Suite", "visible": True}
        except Exception as com_err:
            com_msg = str(com_err)
        # 2) cst.interface DesignEnvironment
        try:
            de = connect_cst_interface()
            return {"ok": True, "real": True, "method": "CST Python Library (cst.interface)", "version": "CST Studio Suite (cst.interface)"}
        except Exception as cst_err:
            cst_msg = str(cst_err)
        # 3) MATLAB actxserver('CSTStudio.application') — MATLAB can drive CST via COM natively!
        if find_matlab_exe():
            try:
                r = run_matlab("cst_test = actxserver('CSTStudio.application'); disp('CST_FROM_MATLAB_OK');", timeout_sec=120)
                if "CST_FROM_MATLAB_OK" in r["output"]:
                    return {"ok": True, "real": True, "method": "MATLAB COM link (actxserver('CSTStudio.application'))", "version": "CST via MATLAB actxserver"}
            except Exception:
                pass
        raise RuntimeError(
            "Could not connect to CST Studio Suite on this PC. Details: "
            f"COM: {com_msg[:200]} | cst.interface: {cst_msg[:200]}. "
            "Make sure CST Studio Suite is installed and licensed, and run 'pip install pywin32' for COM control."
        )


def download_file(url, dest, token=None):
    headers = {"User-Agent": "NOVAA-Bridge"}
    if token:
        headers["Authorization"] = "token " + token
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
        shutil.copyfileobj(resp, out)


def build_patch_vba(p):
    f0 = float(p.get("f0Ghz", 4.8))
    span = max(0.2, f0 * 0.4)
    fmin = max(0.1, float(p.get("fMinGhz") or (f0 - span)))
    fmax = float(p.get("fMaxGhz") or (f0 + span))
    er = float(p.get("er", 2.2))
    tand = float(p.get("tanDelta", 0.0007))
    h = float(p.get("hMm", 1.5))
    pw = float(p.get("patchW", 68))
    pl = float(p.get("patchL", 68))
    gw = float(p.get("groundW", 90))
    gl = float(p.get("groundL", 90))
    shape = str(p.get("shape", "patch")).lower()
    dual = bool(p.get("dualPol", False))

    lines = [
        "With Units", ' .Geometry "mm"', ' .Frequency "GHz"', ' .Time "ns"', 'End With',
        "With Background", ' .Type "Normal"', ' .Epsilon "1.0"', ' .Mue "1.0"', 'End With',
        "With Material", ' .Reset', ' .Name "Substrate_NOVAA"', ' .Folder ""', ' .Type "Normal"', ' .Epsilon "%s"' % er,
        ' .Mue "1.0"', ' .TanD "%s"' % tand, ' .TanDFreq "%s"' % f0, ' .TanDGiven "True"', ' .Create', 'End With',
        # Ground plane (z = -0.035 .. 0)
        "With Brick", ' .Reset', ' .Name "ground"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
        ' .Xrange "%s", "%s"' % (-gw/2, gw/2), ' .Yrange "%s", "%s"' % (-gl/2, gl/2),
        ' .Zrange "-0.035", "0"', ' .Create', 'End With',
        # Substrate slab (z = 0 .. h)
        "With Brick", ' .Reset', ' .Name "substrate"', ' .Component "antenna"', ' .Material "Substrate_NOVAA"',
        ' .Xrange "%s", "%s"' % (-gw/2, gw/2), ' .Yrange "%s", "%s"' % (-gl/2, gl/2),
        ' .Zrange "0", "%s"' % h, ' .Create', 'End With',
    ]
    if shape == "cross":
        sw = float(p.get("armW", pw * 0.45))
        lines += [
            "With Brick", ' .Reset', ' .Name "patch_arm1"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
            ' .Xrange "%s", "%s"' % (-pw/2, pw/2), ' .Yrange "%s", "%s"' % (-sw/2, sw/2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035), ' .Create', 'End With',
            "With Brick", ' .Reset', ' .Name "patch_arm2"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
            ' .Xrange "%s", "%s"' % (-sw/2, sw/2), ' .Yrange "%s", "%s"' % (-pl/2, pl/2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035), ' .Create', 'End With',
        ]
    else:
        lines += [
            "With Brick", ' .Reset', ' .Name "patch"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
            ' .Xrange "%s", "%s"' % (-pw/2, pw/2), ' .Yrange "%s", "%s"' % (-pl/2, pl/2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035), ' .Create', 'End With',
        ]

    # Feed probe position along Y
    fy = pl * 0.25
    lines += [
        # Feed pin conductor from ground to patch (copper pin at feed point)
        "With Cylinder", ' .Reset', ' .Name "feed_pin1"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
        ' .OuterRadius "0.25"', ' .InnerRadius "0"', ' .Axis "z"', ' .Zrange "0", "%s"' % (h + 0.035),
        ' .Xcenter "0"', ' .Ycenter "%s"' % fy, ' .Segments "0"', ' .Create', 'End With',
        # Discrete port (from ground to feed line height, offset slightly so it lands on mesh well)
        "With DiscretePort", ' .Reset', ' .PortNumber "1"', ' .Type "SParameter"', ' .Impedance "50.0"',
        ' .SetP1 "False", "0", "%s", "0.0"' % fy, ' .SetP2 "False", "0", "%s", "%s"' % (fy, h),
        ' .LocalCoordinates "False"', ' .Monitor "True"', ' .Create', 'End With',
    ]
    if dual:
        fx2 = pw * 0.25
        lines += [
            "With Cylinder", ' .Reset', ' .Name "feed_pin2"', ' .Component "antenna"', ' .Material "Copper (annealed)"',
            ' .OuterRadius "0.25"', ' .InnerRadius "0"', ' .Axis "z"', ' .Zrange "0", "%s"' % (h + 0.035),
            ' .Xcenter "%s"' % fx2, ' .Ycenter "0"', ' .Segments "0"', ' .Create', 'End With',
            "With DiscretePort", ' .Reset', ' .PortNumber "2"', ' .Type "SParameter"', ' .Impedance "50.0"',
            ' .SetP1 "False", "%s", "0", "0.0"' % fx2, ' .SetP2 "False", "%s", "0", "%s"' % (fx2, h),
            ' .LocalCoordinates "False"', ' .Monitor "True"', ' .Create', 'End With',
        ]

    # Boundaries open (expanded by λ/4 via boundary offset)
    bloat = max(20, (c_lambda_mm(f0)) * 0.35)
    bx = gw/2 + bloat
    by = gl/2 + bloat
    bz0 = -bloat
    bz1 = h + bloat
    lines += [
        "With Boundary", ' .Xmin "open"', ' .Xmax "open"', ' .Ymin "open"', ' .Ymax "open"', ' .Zmin "open"', ' .Zmax "open"', 'End With',
        "With Background", ' .ApplyInAllDirections "False"', ' .XminSpace "%s"' % bloat, ' .XmaxSpace "%s"' % bloat,
        ' .YminSpace "%s"' % bloat, ' .YmaxSpace "%s"' % bloat, ' .ZminSpace "%s"' % bloat, ' .ZmaxSpace "%s"' % bloat, 'End With',
        "With Monitor", ' .Reset', ' .Name "farfield (f=%s)"' % f0, ' .Dimension "3D"', ' .MonitorType "Farfield"', ' .Frequency "%s"' % f0, ' .Create', 'End With',
        f"Solver.FrequencyRange \"{fmin:.4f}\", \"{fmax:.4f}\"",
        "With Solver", ' .CalculationType "TD-S"', ' .StimulationPort "1"', ' .StimulationMode "All"', ' .SteadyStateLimit "-30"', 'End With',
    ]
    return lines


def c_lambda_mm(f_ghz):
    return 299.792458 / max(0.1, f_ghz)


def parse_ascii_2col(path):
    pts = []
    if not os.path.isfile(path):
        return pts
    with open(path, "r", encoding="utf-8", errors="ignore") as fh:
        for ln in fh:
            s = ln.strip()
            if not s or s.startswith("#") or s.startswith('"') or s.startswith("!"):
                continue
            parts = re.split(r"[\s,;]+", s)
            vals = []
            for p in parts:
                try:
                    vals.append(float(p))
                except ValueError:
                    pass
            if len(vals) >= 2:
                pts.append(vals)
    return pts


def extract_cst_results(mws, job_dir):
    """Extract S11 (and S22 if present) and farfield from CST project COM handle."""
    s11_pts = []
    s22_pts = []
    ff_pts = []
    s11_path = os.path.join(job_dir, "cst_s11_ascii.txt")
    s22_path = os.path.join(job_dir, "cst_s22_ascii.txt")
    ff_path = os.path.join(job_dir, "cst_farfield_ascii.txt")

    def export_tree(tree_path, dest, view="magnitudedb"):
        vba = (
            f'SelectTreeItem "{tree_path}"\n'
            f'With Plot1D\n .Plotview "{view}"\nEnd With\n'
            f'With ASCIIExport\n .Reset\n .FileName "{dest.replace(chr(92), "/")}"\n .Execute\nEnd With'
        )
        try:
            mws.AddToHistory("Export result " + str(time.time()), vba)
            # AddToHistory on result export executes immediately or via Rebuild
            try:
                mws.Rebuild()
            except Exception:
                pass
            if os.path.isfile(dest):
                return True
        except Exception:
            pass
        # Direct COM fallback
        try:
            mws.SelectTreeItem(tree_path)
            ae = mws.ASCIIExport
            ae.Reset()
            ae.FileName(dest)
            ae.Execute()
            if os.path.isfile(dest):
                return True
        except Exception:
            pass
        return False

    # S11 curve
    if export_tree(r"1D Results\S-Parameters\S1,1", s11_path, "magnitudedb"):
        rows = parse_ascii_2col(s11_path)
        for r in rows:
            # CST exports freq in GHz if project units GHz
            f = r[0]
            val = r[1]
            s11_pts.append({"freq": round(f, 5), "s11": round(val, 3), "vswr": round(min(50, (1 + min(0.99999, 10**(val/20))) / max(1e-5, (1 - min(0.99999, 10**(val/20))))) if val <= 5 else 1, 3)})
    else:
        # Result1D fallback (webcast confirmed mws.Result1D(...).Save(file))
        try:
            res = mws.Result1D("1D Results\\S-Parameters\\S1,1")
            res.Save(s11_path)
            rows = parse_ascii_2col(s11_path)
            for r in rows:
                s11_pts.append({"freq": round(r[0], 5), "s11": round(r[1], 3)})
        except Exception:
            pass

    export_tree(r"1D Results\S-Parameters\S2,2", s22_path, "magnitudedb")
    for r in parse_ascii_2col(s22_path):
        s22_pts.append({"freq": round(r[0], 5), "s11": round(r[1], 3)})

    # Farfield Phi=90 cut from farfield ASCII (theta, phi, dB pattern)
    for tree_name in [r"Farfields\farfield", r"Farfields"]:
        pass
    try:
        # Find exact farfield tree path via TreeItemExists
        ff_tree = None
        for cand in ["Farfields\\farfield", r"Farfields\farfield (f=f0)", r"Farfields"]:
            try:
                if mws.TreeItemExists(cand):
                    ff_tree = cand
                    break
            except Exception:
                pass
        if ff_tree is None:
            # search subitems of Farfields
            try:
                sub = mws.GetFirstChildName(r"Farfields")
                while sub:
                    nm = str(sub)
                    if "farfield" in nm.lower():
                        ff_tree = r"Farfields\\" + nm
                        break
                    sub = mws.GetNextItemName(sub)
            except Exception:
                pass
        if ff_tree:
            vba = (
                f'SelectTreeItem "{ff_tree}"\n'
                f'With ASCIIExport\n .Reset\n .Filename "{ff_path.replace(chr(92), "/")}"\n .Export\nEnd With'
            )
            try:
                mws.AddToHistory("Export farfield " + str(time.time()), vba)
                try:
                    mws.Rebuild()
                except Exception:
                    pass
            except Exception:
                try:
                    mws.SelectTreeItem(ff_tree)
                    ae = mws.ASCIIExport
                    ae.Reset()
                    ae.Filename(ff_path)
                    ae.Export()
                except Exception:
                    pass
            rows = parse_ascii_2col(ff_path)
            # farfield ASCII lines are typically: theta phi AbsE ... (0..360 degrees)
            for r in rows:
                theta = r[0]
                val = r[2] if len(r) >= 3 else r[1]
                ff_pts.append({"theta": round(theta % 360, 2), "db": round(val, 3)})
            ff_pts.sort(key=lambda x: x["theta"])
    except Exception:
        pass

    metrics = {}
    if s11_pts:
        mn = min(s11_pts, key=lambda x: x["s11"])
        metrics = {"minS11": mn["s11"], "minFreqGhz": mn["freq"], "points": len(s11_pts)}

    return s11_pts, s22_pts, ff_pts[:720], metrics


def run_cst(body):
    global CST_PRJ
    t0 = time.time()
    conn = connect_cst()
    method = conn["method"]
    job_dir = os.path.join(JOBS_ROOT, "cst_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    os.makedirs(job_dir, exist_ok=True)
    log = [f"[NOVAA CST Bridge] Method: {method}", f"[NOVAA CST Bridge] Job folder: {job_dir}"]

    # Obtain or build project in CST on this PC
    cst_local_path = None
    mode = body.get("mode", "build")  # 'build' | 'existing'

    if mode == "existing":
        if body.get("cstUrl"):
            url = str(body["cstUrl"])
            fname = os.path.basename(url.split("?")[0]) or "project.cst"
            if not fname.lower().endswith(".cst"):
                fname += ".cst"
            local_dl = os.path.join(job_dir, fname)
            log.append(f"Downloading .cst from GitHub: {url}")
            download_file(url, local_dl, body.get("ghToken"))
            cst_local_path = local_dl
            log.append(f"Downloaded {os.path.getsize(cst_local_path)/1024:.1f} KB")
        elif body.get("cstLocalPath"):
            cst_local_path = str(body["cstLocalPath"])
            if not os.path.isfile(cst_local_path):
                raise RuntimeError(f"File not found on PC running the bridge: {cst_local_path}")
        else:
            raise RuntimeError("Provide cstUrl (GitHub file) or cstLocalPath for mode='existing'.")

    s11_pts, s22_pts, ff_pts, metrics = [], [], [], {}
    run_error = None
    prj_save_path = os.path.join(job_dir, "novaa_cst_antenna.cst").replace("\\", "/")

    try:
        # Try COM or cst.interface first
        if "COM" in method:
            app = CST_APP if CST_APP is not None else connect_cst_com()
            mws = app.OpenFile(cst_local_path) if (mode == "existing" and cst_local_path) else app.NewMWS()
            CST_PRJ = mws
            log.append("Opened CST Microwave Studio project.")
            if mode == "build":
                vba_lines = build_patch_vba(body)
                # Split into manageable history steps so CST logs each cleanly
                chunks = [vba_lines[i:i+18] for i in range(0, len(vba_lines), 18)]
                for idx, ch in enumerate(chunks):
                    mws.AddToHistory(f"NOVAA geometry & setup {idx+1}", "\n".join(ch))
                mws.SaveAs(prj_save_path, False)
                log.append(f"Built antenna geometry in CST (L={body.get('patchL')}mm, W={body.get('patchW')}mm, εr={body.get('er')}, h={body.get('hMm')}mm).")

            log.append("Starting CST solver (Solver.Start)...")
            solver = mws.Solver
            solver.Start()
            log.append("Solver finished! Extracting S-parameters and farfield results...")
            s11_pts, s22_pts, ff_pts, metrics = extract_cst_results(mws, job_dir)
            try:
                mws.Save()
            except Exception:
                pass

        elif "cst.interface" in method or "Python Library" in method:
            de = CST_DE if CST_DE is not None else connect_cst_interface()
            if mode == "existing" and cst_local_path:
                prj = de.open_project(cst_local_path)
            else:
                prj = de.new_mws()
            CST_PRJ = prj
            log.append("Connected CST Microwave Studio modeler via cst.interface.")
            if mode == "build":
                vba_lines = build_patch_vba(body)
                chunks = [vba_lines[i:i+18] for i in range(0, len(vba_lines), 18)]
                for idx, ch in enumerate(chunks):
                    prj.modeler.add_to_history(f"NOVAA setup {idx+1}", "\n".join(ch))
                prj.save(prj_save_path)
                log.append("Built antenna geometry via modeler history.")
            log.append("Running CST solver (modeler.run_solver())...")
            prj.modeler.run_solver()
            log.append("Solver finished! Reading result files...")
            # Try reading via VBA macro inside modeler to export ASCII
            s11_out = os.path.join(job_dir, "cst_s11.txt").replace("\\", "/")
            vba_exp = (
                f'OpenFile "{(prj_save_path)}"' if mode != "existing" else ""
            )
            macro_vba = (
                'SelectTreeItem "1D Results\\S-Parameters\\S1,1"\n'
                'With Plot1D\n .Plotview "magnitudedb"\nEnd With\n'
                f'With ASCIIExport\n .Reset\n .FileName "{s11_out}"\n .Execute\nEnd With'
            )
            try:
                prj.modeler.add_to_history("export_s11_novaa", macro_vba)
            except Exception:
                pass
            # Use cst.results to read S-parameters directly (standard library of CST!)
            try:
                find_cst_python_lib_dirs()
                import cst.results  # type: ignore
                mod_path = prj.get_project_path("Project") if hasattr(prj, "get_project_path") else os.path.join(job_dir, "novaa_cst_antenna.cst").replace(".cst", "") + ".cst"
                rf = cst.results.ProjectFile(prj_save_path if mode == "build" else (cst_local_path or prj_save_path), allow_interactive=True)
                r3d = rf.get_3d()
                item = r3d.get_result_item("1D Results\\S-Parameters\\S1,1")
                xs = list(item.get_xdata())
                ys = list(item.get_ydata())
                for x, y in zip(xs, ys):
                    s11_pts.append({"freq": round(float(x), 5), "s11": round(float(y), 3)})
            except Exception as e_res:
                log.append(f"cst.results read note: {str(e_res)[:160]}")
                rows = parse_ascii_2col(s11_out)
                for r in rows:
                    s11_pts.append({"freq": round(r[0], 5), "s11": round(r[1], 3)})
        else:
            # MATLAB actxserver('CSTStudio.application') fallback path
            pass
    except Exception as e:
        run_error = str(e)

    # If primary route failed and MATLAB is available, run CST through MATLAB's actxserver COM interface!
    if (not s11_pts and run_error) and find_matlab_exe():
        log.append("Trying MATLAB -> CST COM bridge (actxserver('CSTStudio.application'))...")
        s11_file = os.path.join(job_dir, "matlab_cst_s11.csv").replace("\\", "/")
        m_code = build_matlab_cst_script(mode, cst_local_path, body, s11_file)
        r = run_matlab(m_code, timeout_sec=int(body.get("timeoutSec") or 900))
        log.append("MATLAB CST output:\n" + r["output"][-2000:])
        if os.path.isfile(s11_file):
            with open(s11_file) as fh:
                for ln in fh:
                    p = ln.strip().split(",")
                    if len(p) >= 2:
                        try:
                            s11_pts.append({"freq": round(float(p[0]), 5), "s11": round(float(p[1]), 3)})
                        except ValueError:
                            pass
            if s11_pts:
                mn = min(s11_pts, key=lambda x: x["s11"])
                metrics = {"minS11": mn["s11"], "minFreqGhz": mn["freq"], "points": len(s11_pts)}
                run_error = None

    duration = round(time.time() - t0, 2)
    if run_error and not s11_pts:
        return {
            "ok": False, "real": True, "method": method, "log": log,
            "error": f"CST run error: {run_error}", "durationSec": duration, "jobDir": job_dir,
        }

    return {
        "ok": True, "real": True, "method": method, "log": log,
        "s11": s11_pts, "s22": s22_pts, "farfield": ff_pts,
        "metrics": metrics, "durationSec": duration, "jobDir": job_dir,
        "cstFile": prj_save_path if mode == "build" else cst_local_path,
        "summary": f"CST Studio Suite completed in {duration}s. {len(s11_pts)} S11 points, {len(ff_pts)} farfield samples. Min S11 = {metrics.get('minS11', 'n/a')} dB at {metrics.get('minFreqGhz', 'n/a')} GHz.",
    }


def build_matlab_cst_script(mode, cst_local_path, body, s11_file):
    lines = [
        "cst_app = actxserver('CSTStudio.application');",
        "try, cst_app.invoke('setVisible', true); catch, end",
    ]
    if mode == "existing" and cst_local_path:
        cp = cst_local_path.replace("\\", "/")
        lines.append(f"mws = cst_app.invoke('OpenFile', '{cp}');")
    else:
        f0 = float(body.get("f0Ghz", 4.8))
        vba = build_patch_vba(body)
        lines.append("mws = cst_app.invoke('NewMWS');")
        chunks = [vba[i:i+16] for i in range(0, len(vba), 16)]
        for idx, ch in enumerate(chunks):
            vba_str = "\n".join(ch).replace("'", "''")
            lines.append(f"mws.invoke('AddToHistory', 'novaa_step_{idx+1}', '{vba_str}');")
        lines.append(f"f0 = {f0};")
        lines.append(f"solver = mws.invoke('Solver');")
        lines.append("solver.invoke('Start');")
    if mode == "existing":
        lines.append("solver = mws.invoke('Solver');")
        lines.append("solver.invoke('Start');")
    lines += [
        "r = mws.invoke('Result1D', '1D Results\\S-Parameters\\S1,1');",
        "tmpf = [tempname '.txt'];",
        "r.invoke('Save', tmpf);",
        f"fmat = fopen('{s11_file}', 'w');",
        "raw = fileread(tmpf);",
        "linesc = regexp(raw, '\\r?\\n', 'split');",
        "for kk = 1:numel(linesc)",
        "  st = strtrim(linesc{kk});",
        "  if isempty(st) || st(1) == '#' || st(1) == '\"', continue; end",
        "  nums = str2num(st); %#ok<ST2NM>",
        "  if numel(nums) >= 2, fprintf(fmat, '%.6f,%.4f\\n', nums(1), nums(2)); end",
        "end",
        "fclose(fmat);",
        "disp('CST_VIA_MATLAB_DONE_OK');",
    ]
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# HTTP server with full CORS + Chrome Private Network Access support
# ---------------------------------------------------------------------------
class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stdout.write("[bridge] " + (fmt % args) + "\n")
        sys.stdout.flush()

    def _cors(self, code=200, payload=None):
        data = json.dumps(payload if payload is not None else {}, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._cors(200, {"ok": True})

    def do_GET(self):
        try:
            path = self.path.split("?")[0]
            if path in ("/health", "/", "/status"):
                mi = matlab_info()
                ci = find_cst_install_info()
                self._cors(200, {
                    "ok": True, "realBridge": True, "bridgeVersion": BRIDGE_VERSION,
                    "hostname": socket.gethostname(), "platform": platform.platform(),
                    "matlab": {
                        "installed": mi["installed"], "version": mi["version"],
                        "engineApiAvailable": mi["engineApiAvailable"], "exe": mi["exe"],
                    },
                    "cst": ci,
                    "jobsDir": JOBS_ROOT,
                })
            else:
                self._cors(404, {"error": "Unknown endpoint"})
        except Exception as e:
            self._cors(500, {"error": str(e), "trace": traceback.format_exc()[-1000:]})

    def do_POST(self):
        path = self.path.split("?")[0]
        try:
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            body = json.loads(raw.decode("utf-8")) if raw else {}

            if path == "/matlab/connect":
                res = connect_matlab()
                self._cors(200, res)
            elif path == "/matlab/run":
                code = str(body.get("code") or "")
                if not code.strip():
                    self._cors(400, {"error": "Empty MATLAB code"})
                    return
                res = run_matlab(code, timeout_sec=int(body.get("timeoutSec") or 240))
                self._cors(200, res)
            elif path == "/cst/connect":
                res = connect_cst()
                self._cors(200, res)
            elif path == "/cst/run":
                res = run_cst(body)
                self._cors(200, res)
            else:
                self._cors(404, {"error": f"Unknown POST endpoint {path}"})
        except subprocess.TimeoutExpired:
            self._cors(200, {"ok": False, "real": True, "error": "Execution timed out on bridge PC.", "output": ""})
        except Exception as e:
            self._cors(200, {"ok": False, "real": True, "error": str(e), "trace": traceback.format_exc()[-1200:]})


def main():
    global PORT
    if "--selftest" in sys.argv:
        mi = matlab_info()
        ci = find_cst_install_info()
        report = {
            "bridgeVersion": BRIDGE_VERSION,
            "matlab": mi,
            "cst": ci,
            "verdict": {
                "matlabReady": bool(mi.get("installed")),
                "cstReady": bool(ci.get("installed")),
            },
        }
        print(json.dumps(report, indent=2, ensure_ascii=False))
        print("SELFTEST_DONE: run 'python aneean_bridge.py' to start the bridge server." if (mi.get("installed") or ci.get("installed")) else "SELFTEST_DONE: MATLAB/CST not detected on this PC yet - install them or set PATH/MATLAB_ROOT, then re-run.")
        return
    if "--port" in sys.argv:
        try:
            PORT = int(sys.argv[sys.argv.index("--port") + 1])
        except Exception:
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("=" * 68)
    print(" NOVAA MATLAB + CST Studio Bridge Agent  (v%s)" % BRIDGE_VERSION)
    print(" Running at: http://127.0.0.1:%d" % PORT)
    print(" Jobs folder: %s" % JOBS_ROOT)
    mi = matlab_info()
    ci = find_cst_install_info()
    print(" MATLAB found: %s (%s)" % (mi["installed"], mi["exe"] or "not found — set PATH or MATLAB_ROOT"))
    print(" CST detected: %s (COM=%s, cst.interface=%s)" % (ci["installed"], ci["comAvailable"], ci["cstInterfaceAvailable"]))
    print(" Keep this window open while using NOVAA on the website. Ctrl+C to stop.")
    print("=" * 68, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping NOVAA bridge...")
        srv.shutdown()


if __name__ == "__main__":
    main()
