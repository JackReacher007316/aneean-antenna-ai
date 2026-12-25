#!/usr/bin/env python3
"""Ram Antenna | Option A: paired, direct MATLAB & CST desktop link.

Run with Python 3.10+ on the computer with the licensed applications.
Uses only the standard library for transport. MATLAB Engine for Python, CST's
Python libraries and Windows pywin32 are detected when installed. Use the code
printed in this terminal only in your trusted Ram Antenna tab. Review local files
and MATLAB scripts before running them. Ctrl+C stops the bridge.
"""

import base64
import glob
import http.server
import io
import json
import math
import os
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from datetime import datetime

PORT = 8765
BRIDGE_VERSION = "2.3.0"
PAIRING_CODE = secrets.token_urlsafe(12)
PAIRED_ORIGIN = None
PAIR_LOCK = threading.RLock()
RECENT_JOBS = set()
KIT_ROOT = os.path.dirname(os.path.abspath(__file__))
KIT_WORK_DIR = KIT_ROOT
JOBS_ROOT = os.path.join(os.path.expanduser("~"), "novaa_jobs")
os.makedirs(JOBS_ROOT, exist_ok=True)
MAX_PROJECT_SIZE = 256 * 1024 * 1024
MAX_JSON_SIZE = 4 * 1024 * 1024
MATLAB_ENGINE = None
MATLAB_COM = None
MATLAB_BATCH = None
CST_APP = None
CST_DE = None
CST_PRJ = None


def new_job(app):
    prefix = app + "_" + datetime.now().strftime("%Y%m%d_%H%M%S_")
    return tempfile.mkdtemp(prefix=prefix, dir=JOBS_ROOT)


def init_automation():
    # COM proxies are apartment-bound. A single long-lived thread per solver
    # owns the initial connection, status probes AND subsequent solver calls.
    if os.name == "nt":
        try:
            import pythoncom

            pythoncom.CoInitialize()
        except ImportError:
            pass


class Busy(Exception):
    pass


class Application:
    def __init__(self, key):
        self.key = key
        self.worker = ThreadPoolExecutor(max_workers=1, initializer=init_automation, thread_name_prefix=key)
        self.guard = threading.Lock()
        self.info = None
        self.error = None
        self.probing = None
        self.timeouts = 0

    def connect(self):
        if not self.guard.acquire(False):
            raise Busy("The application is busy. Wait for the current operation to finish.")
        try:
            if self.probing and not self.probing.done():
                raise Busy(
                    "This application is still busy. Check for open desktop dialogs or restart the bridge."
                )
            self.probing = None
            self.timeouts = 0
            connector = connect_matlab if self.key == "matlab" else connect_cst
            self.info = self.worker.submit(connector).result()
            self.error = None
            return dict(self.info, ok=True, real=True)
        except Exception as e:
            self.info = None
            self.error = str(e)
            raise
        finally:
            self.guard.release()

    def run(self, fn, *args):
        if not self.guard.acquire(False):
            raise Busy("Another job is already running for this application.")
        try:
            if self.probing and not self.probing.done():
                raise Busy("Waiting for a session check. Make sure the desktop application is responding.")
            if not self.info:
                raise Busy("Connect the application before submitting a job.")
            return self.worker.submit(fn, *args).result()
        finally:
            self.guard.release()

    def status(self, verify):
        if verify and self.info and self.guard.acquire(False):
            try:
                # Don't stack probes while a modal dialog in the application is blocking.
                if self.probing is None:
                    fn = matlab_version if self.key == "matlab" else cst_probe
                    self.probing = self.worker.submit(fn)
                try:
                    self.probing.result(timeout=2.5)
                    self.probing = None
                    self.timeouts = 0
                except FutureTimeout:
                    self.timeouts += 1
                    if self.timeouts < 2:
                        return dict(self.info, connected=True, busy=True)
                    self.info = None
                    self.error = "Session check timed out. Check for open dialogs or restart the bridge."
                except Exception:
                    self.probing = None
                    self.info = None
                    self.error = "The desktop session ended. Connect again."
            finally:
                self.guard.release()
        return dict(self.info or {}, connected=bool(self.info), busy=self.guard.locked(), error=self.error)


APPLICATIONS = {key: Application(key) for key in ("matlab", "cst")}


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


def _matlab_cli_cmds(exe, matlab_cmd):
    """Execution attempts for a MATLAB command string.

    R2013b and newer use `matlab -batch`; older releases do not know -batch,
    so they use `-nodesktop -r`. Returns [(argv, method), ...].
    """
    rel = _parse_release(exe)
    use_batch = not (rel and (rel[0] < 2013 or (rel[0] == 2013 and rel[1] == 1)))
    batch = ([exe, "-batch", matlab_cmd], "MATLAB -batch")
    legacy = ([exe, "-nodesktop", "-nosplash", "-r", matlab_cmd], "MATLAB -nodesktop -r")
    return [batch, legacy] if use_batch else [legacy]


def find_matlab_exe():
    # Explicit override: set MATLAB_EXE to a full path to force one installation
    # (e.g. MATLAB_EXE=C:\\Program Files\\MATLAB\\R2024b\\bin\\matlab.exe).
    override = os.environ.get("MATLAB_EXE", "").strip()
    if override and os.path.isfile(override):
        return override
    candidates = []
    root = os.environ.get("MATLAB_ROOT")
    if root:
        for pat in ("bin/matlab*", "*/bin/matlab*", "*/*/bin/matlab*"):
            candidates.extend(glob.glob(os.path.join(root, pat)))
    exe = shutil.which("matlab") or shutil.which("matlab.exe")
    if exe:
        candidates.append(exe)
    for pattern in (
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
    ):
        candidates.extend(glob.glob(pattern))
    uniq = [c for c in dict.fromkeys(candidates) if c and os.path.isfile(c)]
    if not uniq:
        return None
    # Latest MATLAB first: R2025b > R2024b > R2024a ...
    uniq.sort(key=lambda pth: (_parse_release(pth) or (0, 0), pth), reverse=True)
    return uniq[0]


def find_cst_python_lib_dirs():
    roots = [os.environ.get("CST_ROOT", "")]
    for pattern in (
        r"C:\Program Files\CST Studio Suite*",
        r"C:\Program Files\SIMULIA*\*",
        r"C:\Program Files\Dassault Systemes\*",
        r"D:\CST Studio Suite*",
        "/opt/cst*",
    ):
        roots.extend(glob.glob(pattern))
    for base in sorted({r for r in roots if r}):
        for folder in ("AMD64", "LinuxAMD64", ""):
            lib = os.path.join(base, folder, "python_cst_libraries")
            if lib not in sys.path and os.path.isdir(lib):
                sys.path.insert(0, lib)
    return roots


def discover():
    # Discovery only. Do not open an application or consume a license on pair.
    from importlib.util import find_spec

    def installed(package):
        try:
            return find_spec(package) is not None
        except Exception:  # Vendor packages can also reject an incompatible Python release.
            return False

    def registered(name):
        if os.name != "nt":
            return False
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, name):
                return True
        except OSError:
            return False

    roots = find_cst_python_lib_dirs()
    cst_python = installed("cst.interface")
    cst_com = registered("CSTStudio.Application")
    engine = installed("matlab.engine")
    return {
        "matlab": {
            "installed": bool(find_matlab_exe() or engine or registered("Matlab.Application")),
            "engineApiAvailable": engine,
        },
        "cst": {
            "installed": bool(cst_com or cst_python or any(r and os.path.isdir(r) for r in roots)),
            "cstInterfaceAvailable": cst_python,
            "comAvailable": cst_com and installed("win32com.client"),
        },
    }


def matlab_version():
    if MATLAB_ENGINE is not None:
        version = str(MATLAB_ENGINE.version(nargout=1)).strip()
    elif MATLAB_COM is not None:
        version = str(MATLAB_COM.Execute("disp(version)")).strip()
    elif MATLAB_BATCH and os.path.isfile(MATLAB_BATCH):
        return "Batch ready"
    else:
        raise RuntimeError("MATLAB is not connected.")
    if not version or "???" in version:
        raise RuntimeError("No response from MATLAB.")
    return version[:96]


def connect_matlab():
    global MATLAB_ENGINE, MATLAB_COM, MATLAB_BATCH
    if MATLAB_ENGINE is not None or MATLAB_COM is not None:
        try:
            return {
                "method": "MATLAB Engine" if MATLAB_ENGINE is not None else "MATLAB Desktop COM",
                "version": matlab_version(),
            }
        except Exception:
            MATLAB_ENGINE = MATLAB_COM = None
    MATLAB_BATCH = None
    engine = None
    try:
        import matlab.engine as engine

        # A user can explicitly share an already open MATLAB desktop by calling
        # matlab.engine.shareEngine in its command window.
        names = engine.find_matlab()
        if names:
            MATLAB_ENGINE = engine.connect_matlab(names[0])
            return {"method": "Shared MATLAB Engine", "version": matlab_version()}
    except Exception:
        MATLAB_ENGINE = None
    if os.name == "nt":
        try:
            import win32com.client

            MATLAB_COM = win32com.client.GetActiveObject("Matlab.Desktop.Application")
            return {"method": "Shared MATLAB Desktop COM", "version": matlab_version()}
        except Exception:
            MATLAB_COM = None
    if engine is not None:
        try:
            MATLAB_ENGINE = engine.start_matlab()
            return {"method": "MATLAB Engine", "version": matlab_version()}
        except Exception:
            MATLAB_ENGINE = None
    if os.name == "nt":
        try:
            import win32com.client

            MATLAB_COM = win32com.client.Dispatch("Matlab.Desktop.Application")
            return {"method": "MATLAB Desktop COM", "version": matlab_version()}
        except Exception:
            MATLAB_COM = None
    exe = find_matlab_exe()
    if not exe:
        raise RuntimeError(
            "MATLAB was not found. Install the licensed application and set MATLAB_ROOT (or MATLAB_EXE to the exact matlab executable) or add its bin directory to PATH. For a running session, install MATLAB Engine for Python and call matlab.engine.shareEngine."
        )
    # A batch probe only proves that a job can start, not a persistent connection.
    probe_text = "fprintf('NOVAA_VERSION:%s %s\\n',version,version('-release'))"
    last_out = ""
    for argv, method in _matlab_cli_cmds(exe, probe_text):
        probe = subprocess.run(
            argv,
            cwd=JOBS_ROOT,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
            timeout=180,
        )
        last_out = probe.stdout or ""
        match = re.search("NOVAA_VERSION:([^\r\n]+)", last_out)
        if probe.returncode == 0 and match:
            MATLAB_BATCH = exe
            raw_ver = match[1].strip()
            m_rel = re.search(r"R\d{4}[ab]", raw_ver)
            ver_out = m_rel.group(0) if m_rel else raw_ver[:96]
            return {"method": method, "batch": True, "version": ver_out}
    raise RuntimeError(
        "MATLAB batch check failed. Verify your license and MATLAB installation. "
        + last_out[-340:]
    )


def m_string(value):
    return str(value).replace("\\", "/").replace("'", "''")


def matlab_entry(job_dir, run_dir, script_id):
    # The nested script has its own function workspace. Even scripts which
    # clear variables cannot reset the outer list of pre-existing figures.
    return f"""novaa_export_job();
function novaa_export_job()
  oldDir = pwd; oldPath = path;
  restoreDir = onCleanup(@() cd(oldDir));
  restorePath = onCleanup(@() path(oldPath));
  existing = findall(groot, 'Type', 'figure');
  addpath('{m_string(job_dir)}','-begin');
  cd('{m_string(run_dir)}');
  novaa_do_run();
  drawnow;
  figs = findall(groot, 'Type', 'figure');
  try, ufigs = findall(groot, '-isa', 'matlab.ui.Figure'); catch, ufigs = []; end
  figs = sort(unique([figs(:); ufigs(:)]));
  k = 0;
  for n=1:numel(figs)
    f=figs(n);
    if any(f == existing(isgraphics(existing))), continue; end
    k=k+1;
    filename=fullfile('{m_string(job_dir)}',sprintf('novaa_matlab_fig_%02d.png', k));
    try
      exportgraphics(f,filename,'Resolution',200);
    catch
      saveas(f,filename);
    end
  end
  disp('NOVAA_DONE_OK:{script_id}');
end
function novaa_do_run()
  novaa_input_{script_id};
  if exist('novaa_patch_samples','var') && isnumeric(novaa_patch_samples) && size(novaa_patch_samples,2)==2
     writematrix(novaa_patch_samples, '{m_string(job_dir)}/s11.csv');
  end
end
"""


def run_matlab(code, timeout_sec=480, work_dir=None):
    if not str(code).strip():
        raise ValueError("Provide a MATLAB script.")
    t0 = time.monotonic()
    job_dir = new_job("matlab")
    run_dir = job_dir
    if work_dir:
        candidate = os.path.realpath(work_dir)
        root = os.path.realpath(KIT_WORK_DIR)
        if not os.path.isdir(candidate) or os.path.commonpath([candidate, root]) != root:
            raise ValueError("Choose a working folder inside the bridge kit folder.")
        run_dir = candidate
    script_id = secrets.token_hex(6)
    marker = "NOVAA_DONE_OK:" + script_id
    entry = os.path.join(job_dir, "novaa_entry.m")
    with open(os.path.join(job_dir, "novaa_input_" + script_id + ".m"), "w", encoding="utf-8") as f:
        f.write(code)
    with open(entry, "w", encoding="utf-8") as f:
        f.write(matlab_entry(job_dir, run_dir, script_id))
    cmd = "run('" + m_string(entry) + "');"
    # An execution error must never rerun the script on another backend.
    if MATLAB_ENGINE is not None:
        stdout, stderr = io.StringIO(), io.StringIO()
        MATLAB_ENGINE.eval(cmd, nargout=0, stdout=stdout, stderr=stderr)
        output = stdout.getvalue() + "\n" + stderr.getvalue()
        method = "MATLAB Engine"
    elif MATLAB_COM is not None:
        output = str(MATLAB_COM.Execute(cmd))
        method = "Desktop COM"
    elif MATLAB_BATCH:
        t_start = time.monotonic()
        output = ""
        method = "MATLAB -batch"
        proc = None
        for argv, meth in _matlab_cli_cmds(MATLAB_BATCH, cmd):
            proc = subprocess.run(
                argv,
                cwd=job_dir,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                errors="replace",
                timeout=max(10, min(600, timeout_sec)),
            )
            output = proc.stdout or ""
            method = meth
            if proc.returncode == 0:
                break
            joined = output.lower()
            if meth == "MATLAB -batch" and (
                "-batch" in joined
                or "unrecognized" in joined
                or "unknown option" in joined
                or "invalid option" in joined
                or (time.monotonic() - t_start) < 20
            ):
                continue
            break
        if proc is None or proc.returncode != 0:
            raise RuntimeError("MATLAB batch failed: " + output[-1000:])
    else:
        raise RuntimeError("Connect MATLAB first.")
    if marker not in output:
        raise RuntimeError("MATLAB did not finish this script. " + output[-1000:])
    output = output.replace(marker, "").strip()
    images = []
    for filename in sorted(glob.glob(os.path.join(job_dir, "novaa_matlab_fig_*.png")))[:12]:
        if os.path.islink(filename) or os.path.getsize(filename) > 8 * 1024 * 1024:
            continue
        with open(filename, "rb") as image:
            images.append("data:image/png;base64," + base64.b64encode(image.read()).decode("ascii"))
    data = parse_ascii_2col(os.path.join(job_dir, "s11.csv"))
    sweep = [
        {"freq": row[0], "s11": row[1]} for row in data if all(math.isfinite(value) for value in row[:2])
    ]
    RECENT_JOBS.add(job_dir)
    return {
        "ok": True,
        "real": True,
        "method": method,
        "jobId": script_id,
        "jobDir": job_dir,
        "durationSec": round(time.monotonic() - t0, 2),
        "s11": sweep,
        "images": images,
        "output": output[-60000:] or "Script finished without console output.",
    }


def com_object(app, name):
    obj = getattr(app, name)
    # With late binding a CST interface may be exposed as a no-argument method.
    return obj() if callable(obj) and not hasattr(obj, "_oleobj_") else obj


def cst_probe():
    if CST_DE is not None:
        check = getattr(CST_DE, "is_connected", None)
        if check is not None and not (check() if callable(check) else check):
            raise RuntimeError("CST Studio is not responding.")
        listing = getattr(CST_DE, "get_open_projects", None)
        if callable(listing):
            listing()
        version = getattr(CST_DE, "version", None)
        return str(version() if callable(version) else version or "CST Studio Suite")
    if CST_APP is not None:
        for attr in ("FullVersion", "Version", "GetVersion"):
            try:
                value = getattr(CST_APP, attr)
                version = value() if callable(value) else value
                if version:
                    return str(version)[:100]
            except Exception:
                continue
        # Some CST releases don't expose an application version property.
        # Verify the automation object is still reachable without making a model.
        CST_APP._oleobj_.GetIDsOfNames("NewMWS")
        return "CST Studio Suite"
    raise RuntimeError("No active CST session.")


def connect_cst():
    global CST_APP, CST_DE, CST_PRJ
    if CST_DE is not None or CST_APP is not None:
        try:
            return {
                "version": cst_probe(),
                "method": "CST Python interface" if CST_DE is not None else "CST COM",
            }
        except Exception:
            CST_APP = CST_DE = CST_PRJ = None
    find_cst_python_lib_dirs()
    details = []
    try:
        from cst.interface import DesignEnvironment as DE

        if hasattr(DE, "connect_to_any_or_new"):
            CST_DE = DE.connect_to_any_or_new()
        else:
            from cst import interface

            sessions = list(getattr(interface, "running_design_environments", lambda: [])())
            if sessions and hasattr(DE, "connect"):
                CST_DE = DE.connect(sessions[0])
            else:
                CST_DE = DE.new() if hasattr(DE, "new") else DE()
        return {"method": "CST Python interface", "version": cst_probe()}
    except Exception as exc:
        CST_DE = None
        details.append("Python: " + str(exc)[:200])
    if os.name == "nt":
        try:
            import win32com.client

            try:
                CST_APP = win32com.client.GetActiveObject("CSTStudio.Application")
            except Exception:
                CST_APP = win32com.client.Dispatch("CSTStudio.Application")
            return {"method": "CST COM", "version": cst_probe()}
        except Exception as exc:
            CST_APP = None
            details.append("COM: " + str(exc)[:200])
    raise RuntimeError(
        "CST Studio is unavailable. Check the installation, license and CST Python libraries (or pywin32 on Windows). "
        + " · ".join(details)
    )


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

    if (
        not all(math.isfinite(n) and n > 0 for n in [f0, fmin, fmax, er, h, pw, pl, gw, gl])
        or fmin >= fmax
        or not 0 <= tand < 1
    ):
        raise ValueError("Enter valid frequencies, material properties and dimensions.")
    if pw > gw or pl > gl or er < 1 or not 0.1 <= f0 <= 40:
        raise ValueError("Check the patch fits the ground and frequency is within 0.1–40 GHz.")
    lines = [
        'Component.New "antenna"',
        "With Units",
        ' .Geometry "mm"',
        ' .Frequency "GHz"',
        ' .Time "ns"',
        "End With",
        "With Background",
        ' .Type "Normal"',
        ' .Epsilon "1.0"',
        ' .Mue "1.0"',
        "End With",
        "With Material",
        " .Reset",
        ' .Name "Substrate_RAM"',
        ' .Folder ""',
        ' .Type "Normal"',
        ' .Epsilon "%s"' % er,
        ' .Mue "1.0"',
        ' .TanD "%s"' % tand,
        ' .TanDFreq "%s"' % f0,
        ' .TanDGiven "True"',
        " .Create",
        "End With",
        "With Material",
        " .Reset",
        ' .Name "Ram Antenna_Cu"',
        ' .Type "Lossy metal"',
        ' .Kappa "5.8e7"',
        ' .Mue "1"',
        " .Create",
        "End With",
        # Ground plane (z = -0.035 .. 0)
        "With Brick",
        " .Reset",
        ' .Name "ground"',
        ' .Component "antenna"',
        ' .Material "Ram Antenna_Cu"',
        ' .Xrange "%s", "%s"' % (-gw / 2, gw / 2),
        ' .Yrange "%s", "%s"' % (-gl / 2, gl / 2),
        ' .Zrange "-0.035", "0"',
        " .Create",
        "End With",
        # Substrate slab (z = 0 .. h)
        "With Brick",
        " .Reset",
        ' .Name "substrate"',
        ' .Component "antenna"',
        ' .Material "Substrate_RAM"',
        ' .Xrange "%s", "%s"' % (-gw / 2, gw / 2),
        ' .Yrange "%s", "%s"' % (-gl / 2, gl / 2),
        ' .Zrange "0", "%s"' % h,
        " .Create",
        "End With",
    ]
    if shape == "cross":
        sw = min(pw, pl) * 0.45
        lines += [
            "With Brick",
            " .Reset",
            ' .Name "patch_arm1"',
            ' .Component "antenna"',
            ' .Material "Ram Antenna_Cu"',
            ' .Xrange "%s", "%s"' % (-pw / 2, pw / 2),
            ' .Yrange "%s", "%s"' % (-sw / 2, sw / 2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035),
            " .Create",
            "End With",
            "With Brick",
            " .Reset",
            ' .Name "patch_arm2"',
            ' .Component "antenna"',
            ' .Material "Ram Antenna_Cu"',
            ' .Xrange "%s", "%s"' % (-sw / 2, sw / 2),
            ' .Yrange "%s", "%s"' % (-pl / 2, pl / 2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035),
            " .Create",
            "End With",
        ]
    else:
        lines += [
            "With Brick",
            " .Reset",
            ' .Name "patch"',
            ' .Component "antenna"',
            ' .Material "Ram Antenna_Cu"',
            ' .Xrange "%s", "%s"' % (-pw / 2, pw / 2),
            ' .Yrange "%s", "%s"' % (-pl / 2, pl / 2),
            ' .Zrange "%s", "%s"' % (h, h + 0.035),
            " .Create",
            "End With",
        ]

    if shape == "cross":
        lines.append('Solid.Add "antenna:patch_arm1", "antenna:patch_arm2"')

    # Lumped excitation spans the dielectric. Never add a parallel copper short.
    feeds = [(0, -pl * 0.22)]
    if dual:
        feeds.append((pw * 0.22, 0))
    for idx, (fx, fy) in enumerate(feeds, 1):
        lines.extend(
            [
                "With DiscretePort",
                " .Reset",
                f' .PortNumber "{idx}"',
                ' .Type "SParameter"',
                ' .Impedance "50.0"',
                f' .SetP1 "False", "{fx}", "{fy}", "0"',
                f' .SetP2 "False", "{fx}", "{fy}", "{h}"',
                ' .LocalCoordinates "False"',
                ' .Monitor "True"',
                " .Create",
                "End With",
            ]
        )

    # Boundaries open (expanded by λ/4 via boundary offset)
    bloat = max(20, (c_lambda_mm(f0)) * 0.35)
    lines += [
        "With Boundary",
        ' .Xmin "open"',
        ' .Xmax "open"',
        ' .Ymin "open"',
        ' .Ymax "open"',
        ' .Zmin "open"',
        ' .Zmax "open"',
        "End With",
        "With Background",
        ' .ApplyInAllDirections "False"',
        ' .XminSpace "%s"' % bloat,
        ' .XmaxSpace "%s"' % bloat,
        ' .YminSpace "%s"' % bloat,
        ' .YmaxSpace "%s"' % bloat,
        ' .ZminSpace "%s"' % bloat,
        ' .ZmaxSpace "%s"' % bloat,
        "End With",
        "With Monitor",
        " .Reset",
        ' .Name "farfield (f=%s)"' % f0,
        ' .Dimension "3D"',
        ' .MonitorType "Farfield"',
        ' .Frequency "%s"' % f0,
        " .Create",
        "End With",
        f'Solver.FrequencyRange "{fmin:.4f}", "{fmax:.4f}"',
        "With Solver",
        ' .CalculationType "TD-S"',
        ' .StimulationPort "All"',
        ' .StimulationMode "All"',
        ' .SteadyStateLimit "-30"',
        "End With",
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


def frequency_factor(label):
    unit = re.search(r"\b([GMK]?Hz)\b", str(label), re.I)
    return {"GHZ": 1.0, "MHZ": 0.001, "KHZ": 0.000001, "HZ": 1e-9}.get(unit[1].upper()) if unit else None


def cst_python_sweeps(project, log):
    # CST stores complex scattering coefficients, not signed decibel samples.
    import cst.results

    file = cst.results.ProjectFile(project, allow_interactive=True)
    data = file.get_3d()
    sweeps = []
    for port in [1, 2]:
        name = rf"1D Results\S-Parameters\S{port},{port}"
        rows = []
        try:
            signal = data.get_result_item(name)
            unit = getattr(signal, "get_xunit", None)
            factor = frequency_factor(unit()) if callable(unit) else None
            if not factor and port == 1:
                log.append("No axis unit metadata: using GHz. Check the project frequency units.")
            for x, y in zip(signal.get_xdata(), signal.get_ydata()):
                freq = float(x) * (factor or 1.0)
                magnitude = abs(complex(y))
                if math.isfinite(freq) and math.isfinite(magnitude):
                    db = 20 * math.log10(max(magnitude, 1e-15))
                    rows.append({"freq": freq, "s11": round(db, 5)})
        except Exception as exc:
            if port == 1:
                log.append("CST results: " + str(exc)[:200])
        sweeps.append(rows)
    return sweeps


def exported_frequencies(filename, log):
    if not os.path.isfile(filename):
        return []
    with open(filename, encoding="utf-8", errors="replace") as src:
        header = " ".join(src.readline() for _ in range(3))
    factor = frequency_factor(header)
    if not factor:
        log.append("Using GHz for the exported frequency axis. Verify project units.")
    return [
        {"freq": x[0] * (factor or 1.0), "s11": x[1]}
        for x in parse_ascii_2col(filename)
        if all(math.isfinite(n) for n in x[:2])
    ]


def export_cst(project, tree, filename, network=True):
    # Postprocessing belongs outside the history list: a rebuild would discard
    # the new solution. Do not export the previous selection if the tree is absent.
    if CST_APP is not None:
        if not project.SelectTreeItem(tree):
            return False
        if network:
            com_object(project, "Plot1D").PlotView("magnitudedb")
        exporter = com_object(project, "ASCIIExport")
        exporter.Reset()
        exporter.FileName(filename)
        exporter.Execute()
    else:
        dest = filename.replace('"', '""')
        view = 'Plot1D.PlotView "magnitudedb"' if network else ""
        code = f'''Sub Main
  If SelectTreeItem("{tree}") Then
    {view}
    With ASCIIExport
      .Reset
      .FileName "{dest}"
      .Execute
    End With
  End If
End Sub'''
        project.schematic.execute_vba_code(code)
    return os.path.isfile(filename)


def farfield_cut(filename):
    # Only report a known dB far-field monitor. Never combine different phi
    # cuts, polarization columns, or two excitation ports into one trace.
    with open(filename, encoding="utf-8", errors="ignore") as src:
        header = " ".join(src.readline() for _ in range(3)).lower()
    if not ("theta" in header and "phi" in header and "dbi" in header):
        return [], None
    kind = (
        "Directivity"
        if "dir" in header
        else "Realized gain"
        if "realized" in header
        else "Gain"
        if "gain" in header
        else "Field"
    )
    points = {}
    for row in parse_ascii_2col(filename):
        if len(row) < 3 or not all(math.isfinite(n) for n in row[:3]):
            continue
        theta, phi, magnitude = row[:3]
        if abs(phi % 360 - 90) < 0.01:
            angle = theta % 360
        elif abs(phi % 360 - 270) < 0.01:
            angle = (-theta) % 360
        else:
            continue
        points[round(angle, 4)] = round(magnitude, 5)
    return [{"theta": t, "db": points[t]} for t in sorted(points)], kind


def run_cst(body, upload=None):
    global CST_PRJ
    start = time.monotonic()
    job_dir = new_job("cst")
    log = []
    existing = body.get("mode") == "existing" or upload is not None
    path = os.path.join(job_dir, "novaa_project.cst")
    if upload is not None:
        shutil.move(upload, path)
        log.append("Opened browser file as an isolated local job copy.")
    elif existing:
        if body.get("cstUrl"):
            url = urllib.parse.urlparse(str(body["cstUrl"]))
            if url.scheme not in ("https", "http") or not url.path.lower().endswith(".cst"):
                raise ValueError("Use a public https URL ending in .cst.")
            with urllib.request.urlopen(url.geturl(), timeout=60) as response, open(path, "wb") as target:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    if target.tell() + len(chunk) > MAX_PROJECT_SIZE:
                        raise ValueError("This download exceeds 256 MB. Choose a local project instead.")
                    target.write(chunk)
        else:
            original = str(body.get("cstLocalPath", "")).strip()
            if (
                not original.lower().endswith(".cst")
                or not os.path.isfile(original)
                or not os.path.isabs(original)
            ):
                raise ValueError("Provide the full path to a .cst project on this computer.")
            shutil.copyfile(original, path)
        log.append("Solving a copy, leaving the input project unchanged.")
    if existing:
        with open(path, "rb") as f:
            data = f.read(180)
            if not data or b"git-lfs." + b"github.com" in data or b"<!DOCTYPE html" in data:
                raise ValueError(
                    "The selected file is empty, a web page or an LFS pointer. Choose the actual .cst file."
                )
    cst_probe()
    if CST_DE is not None:
        project = CST_DE.open_project(path) if existing else CST_DE.new_mws()
        CST_PRJ = project
        model = getattr(project, "model3d", None) or getattr(project, "modeler", None)
        if not model:
            raise RuntimeError("CST returned no supported 3D modeler for this project.")
        if not existing:
            model.add_to_history("Ram Antenna patch model", "\n".join(build_patch_vba(body)))
            project.save(path)
        log.append("CST Python interface: running the configured solver.")
        if model.run_solver() is False:
            raise RuntimeError("The CST solver was canceled or failed. Inspect its message window.")
        project.save()
    elif CST_APP is not None:
        project = CST_APP.OpenFile(path) if existing else CST_APP.NewMWS()
        CST_PRJ = project
        if not existing:
            project.AddToHistory("Ram Antenna patch model", "\n".join(build_patch_vba(body)))
            project.SaveAs(path, False)
        log.append("CST COM: starting the time-domain solver.")
        if com_object(project, "Solver").Start() is False:
            raise RuntimeError("CST could not start its solver. Inspect the CST messages.")
        project.Save()
    else:
        raise RuntimeError("Connect CST Studio first.")
    log.append("Solver call returned. Reading new job data.")
    sweeps = [[], []]
    try:
        sweeps = cst_python_sweeps(path, log)
    except Exception as exc:
        log.append("CST results API unavailable: " + str(exc)[:180])
    for i in range(2):
        j = i + 1
        if len(sweeps[i]) < 2:
            try:
                filename = os.path.join(job_dir, "S%d%d.txt" % (j, j))
                if export_cst(project, rf"1D Results\S-Parameters\S{j},{j}", filename):
                    sweeps[i] = exported_frequencies(filename, log)
            except Exception as exc:
                log.append("No S%d%d ASCII export: " % (j, j) + str(exc)[:160])
    s11, s22 = sweeps
    ff = []
    quantity = None
    port_label = None
    freq = float(body.get("f0Ghz") or 0)
    if 0 < freq <= 400:
        for candidate in (rf"Farfields\farfield (f={freq:g}) [1]", rf"Farfields\farfield (f={freq:g})"):
            try:
                ff_path = os.path.join(job_dir, "monitor_" + secrets.token_hex(4) + ".txt")
                if export_cst(project, candidate, ff_path, False):
                    ff, quantity = farfield_cut(ff_path)
                    if len(ff) > 1:
                        port_label = "Port 1" if "[1]" in candidate else "Monitor"
                        log.append("Cut from " + candidate)
                        break
            except Exception:
                continue
    if not ff:
        log.append("No matching dB far-field cut (phi = 90 degrees). Check the project monitors in CST.")
    if len(s11) < 2 and len(ff) < 2:
        raise RuntimeError(
            "No S11 sweep or matching far-field trace was returned. Check solver messages, port 1 and available monitors in CST. Local job: "
            + job_dir
        )
    metrics = {}
    if s11:
        low = min(s11, key=lambda p: p["s11"])
        metrics = {"minS11": low["s11"], "minFreqGhz": low["freq"]}
    return {
        "ok": True,
        "real": True,
        "durationSec": round(time.monotonic() - start, 2),
        "jobDir": job_dir,
        "jobId": os.path.basename(job_dir),
        "cstFile": path,
        "log": log,
        "s11": s11,
        "s22": s22,
        "farfield": ff,
        "metrics": metrics,
        "frequency": freq or None,
        "quantity": quantity,
        "port": port_label,
        "summary": (
            "Project copy"
            if existing
            else ("Cross patch" if body.get("shape") == "cross" else "Patch element")
        )
        + f" · {len(s11)} S11 samples · {len(s22)} S22 samples · {len(ff)} far-field samples",
    }


# ---------------------------------------------------------------------------
# Pairing helpers
# ---------------------------------------------------------------------------
def refresh_pairing_code():
    global PAIRING_CODE, PAIRED_ORIGIN
    with PAIR_LOCK:
        PAIRING_CODE = secrets.token_urlsafe(12)
        PAIRED_ORIGIN = None
        RECENT_JOBS.clear()
        print("\n Pairing code: " + PAIRING_CODE, flush=True)


def allowed_origin(origin):
    try:
        parsed = urllib.parse.urlparse(origin)
        return bool(
            parsed.hostname
            and not parsed.username
            and not parsed.password
            and not parsed.path
            and (
                parsed.scheme == "https"
                or (parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost", "::1"))
            )
        )
    except ValueError:
        return False


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        # Never log headers, paths on disk, scripts or pairing credentials.
        pass

    def respond(self, status=200, data=None):
        out = json.dumps(data if data is not None else {}, ensure_ascii=False, allow_nan=False).encode(
            "utf-8"
        )
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(out)))
        origin = self.headers.get("Origin", "")
        if allowed_origin(origin) and (PAIRED_ORIGIN is None or origin == PAIRED_ORIGIN):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header(
                "Access-Control-Allow-Headers", "Content-Type, X-Novaa-Pair, X-Novaa-Frequency"
            )
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store, private, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.wfile.write(out)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def local_host(self):
        return self.headers.get("Host", "").lower() in {"127.0.0.1:%d" % PORT, "localhost:%d" % PORT}

    def do_OPTIONS(self):
        self.respond(200 if self.local_host() else 403)

    def authenticated(self):
        global PAIRED_ORIGIN
        token = self.headers.get("X-Novaa-Pair", "")
        origin = self.headers.get("Origin", "")
        with PAIR_LOCK:
            ok = (
                self.local_host()
                and secrets.compare_digest(token.encode(), PAIRING_CODE.encode())
                and (not origin or allowed_origin(origin))
                and (not PAIRED_ORIGIN or origin == PAIRED_ORIGIN)
            )
            if ok and origin:
                PAIRED_ORIGIN = origin
        if not ok:
            self.respond(401, {"ok": False, "error": "Pair with the code from the bridge terminal."})
        return ok

    def do_GET(self):
        if not self.authenticated():
            return
        route = urllib.parse.urlparse(self.path).path
        if route not in ("/", "/health", "/status"):
            self.respond(404, {"ok": False, "error": "Unknown endpoint."})
            return
        try:
            found = discover()
            for key, app in APPLICATIONS.items():
                status = app.status(route == "/status")
                found[key].update(status)
                found[key]["installed"] = bool(status["connected"] or found[key]["installed"])
            self.respond(
                200,
                {
                    "ok": True,
                    "realBridge": True,
                    "bridgeVersion": BRIDGE_VERSION,
                    "hostname": socket.gethostname(),
                    "platform": platform.system(),
                    **found,
                },
            )
        except Exception as exc:
            self.respond(500, {"ok": False, "error": str(exc)[:500]})

    def receive_project(self, length):
        if length <= 0 or length > MAX_PROJECT_SIZE:
            raise ValueError("Choose a nonempty .cst file up to 256 MB, or use a path on this computer.")
        if self.headers.get_content_type() != "application/octet-stream":
            raise ValueError("Expected a CST project file.")
        freq = float(self.headers.get("X-Novaa-Frequency", "0"))
        if not math.isfinite(freq) or freq < 0 or freq > 400:
            raise ValueError("Check the monitor frequency.")
        # A fresh temporary file per request. The browser never controls its destination name.
        with tempfile.TemporaryDirectory(dir=JOBS_ROOT) as folder:
            uploaded = os.path.join(folder, "source.cst")
            with open(uploaded, "wb") as dst:
                while length:
                    block = self.rfile.read(min(1024 * 1024, length))
                    if not block:
                        raise ValueError("File transfer ended early. Please retry.")
                    dst.write(block)
                    length -= len(block)
            return APPLICATIONS["cst"].run(run_cst, {"mode": "existing", "f0Ghz": freq}, uploaded)

    def dispatch(self, route, body):
        if route == "/disconnect":
            if any(app.guard.locked() for app in APPLICATIONS.values()):
                raise Busy("A job is still running.")
            for app in APPLICATIONS.values():
                app.info = None
                app.error = None
            refresh_pairing_code()
            return {"ok": True}
        if route in ("/matlab/connect", "/cst/connect"):
            return APPLICATIONS[route.split("/")[1]].connect()
        if route == "/matlab/run":
            return APPLICATIONS["matlab"].run(
                run_matlab,
                str(body.get("code") or ""),
                int(body.get("timeoutSec") or 480),
                body.get("workDir"),
            )
        if route == "/cst/run":
            if body.get("mode") not in ("existing", "build"):
                raise ValueError("Choose a project or construct a patch model.")
            return APPLICATIONS["cst"].run(run_cst, body)
        raise ValueError("Unknown desktop operation.")

    def do_POST(self):
        if not self.authenticated():
            return
        try:
            route = urllib.parse.urlparse(self.path).path
            length = int(self.headers.get("Content-Length", "0"))
            if route == "/cst/project":
                reply = self.receive_project(length)
            else:
                if length < 0 or length > MAX_JSON_SIZE:
                    raise ValueError("Request is too large. The JSON limit is 4 MB.")
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("Expected a JSON request.")
                body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
                if not isinstance(body, dict):
                    raise ValueError("Expected a JSON object.")
                reply = self.dispatch(route, body)
            self.respond(200, reply)
        except Busy as exc:
            self.respond(409, {"ok": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.respond(
                504,
                {
                    "ok": False,
                    "error": "The application timed out. Review the local job before trying again.",
                },
            )
        except Exception as exc:
            self.respond(
                422,
                {"ok": False, "error": str(exc)[-1200:] or "Application error. Check the desktop session."},
            )


def main():
    import argparse

    global PORT
    parser = argparse.ArgumentParser(description="Ram Antenna direct solver link")
    parser.add_argument("--port", type=int, default=PORT)
    if "--selftest" in sys.argv:
        print(json.dumps({"bridgeVersion": BRIDGE_VERSION, "devices": discover()}, indent=2, ensure_ascii=False))
        print("SELFTEST_DONE: run 'python novaa_bridge.py' to start the bridge server.")
        return
    PORT = parser.parse_args().port
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        PORT = server.server_port
        print("\n Ram Antenna | Option A - direct desktop link " + BRIDGE_VERSION)
        print(" Address: http://127.0.0.1:%d" % PORT)
        print(" Pairing code: " + PAIRING_CODE, flush=True)
        print(" In Ram Antenna Studio choose Connect solvers. Only pair with your trusted site.")
        print(" The paired site can run scripts on this computer. Never share this code.")
        print(" Jobs folder: " + JOBS_ROOT)
        for key, value in discover().items():
            print(
                " "
                + key.upper()
                + ": "
                + (
                    "installation detected"
                    if value["installed"]
                    else "not detected - check PATH or application setup"
                )
            )
        print(" Keep this terminal open. Press Ctrl+C to stop.\n", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("Stopping desktop link.")
        finally:
            for app in APPLICATIONS.values():
                app.worker.shutdown(wait=False, cancel_futures=True)


if __name__ == "__main__":
    main()
