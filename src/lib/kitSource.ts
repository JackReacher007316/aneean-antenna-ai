import type { ZipEntry } from "./zip";

import { buildAntennaToolboxScript } from "./bridgeClient";

// The solver script is deliberately separate from the cross-shaped CST model.
// It produces real S11, phase and gain, or stops with a toolbox error.
const SAMPLE_MATLAB = buildAntennaToolboxScript(4.8, 2.2, 1.5, 20.2, 24.7, 0.0007);

const CST_MACRO = String.raw`' Novaa Antenna — CST Microwave Studio VBA Macro (.bas)
' Build cross-shaped dual-polarized microstrip patch in CST Studio Suite
' Ground/PCB: 90x90 mm | Cross span: 68x68 mm | Substrate F4BME220 er=2.2 tand=0.0007 h=1.5mm
' Copper 0.035 mm, two 50-ohm lumped ports, sweep 4.3-5.3 GHz, time-domain solver

Sub Main
    Component.New "board"
    With Units
        .Geometry "mm"
        .Frequency "GHz"
        .Time "ns"
    End With

    With Material
        .Reset
        .Name "F4BME220"
        .Folder ""
        .Type "Normal"
        .Epsilon "2.2"
        .Mue "1.0"
        .TanD "0.0007"
        .TanDFreq "4.8"
        .TanDGiven "True"
        .Create
    End With

    With Material
        .Reset
        .Name "Novaa Antenna_Cu"
        .Type "Lossy metal"
        .Kappa "5.8e7"
        .Mue "1"
        .Create
    End With

    ' Ground plane
    With Brick
        .Reset
        .Name "ground"
        .Component "board"
        .Material "Novaa Antenna_Cu"
        .Xrange "-45", "45"
        .Yrange "-45", "45"
        .Zrange "-0.035", "0"
        .Create
    End With

    ' Substrate
    With Brick
        .Reset
        .Name "substrate"
        .Component "board"
        .Material "F4BME220"
        .Xrange "-45", "45"
        .Yrange "-45", "45"
        .Zrange "0", "1.5"
        .Create
    End With

    ' Cross arm 1 (X-long)
    With Brick
        .Reset
        .Name "cross_arm_x"
        .Component "board"
        .Material "Novaa Antenna_Cu"
        .Xrange "-34", "34"
        .Yrange "-13", "13"
        .Zrange "1.5", "1.535"
        .Create
    End With

    ' Cross arm 2 (Y-long)
    With Brick
        .Reset
        .Name "cross_arm_y"
        .Component "board"
        .Material "Novaa Antenna_Cu"
        .Xrange "-13", "13"
        .Yrange "-34", "34"
        .Zrange "1.5", "1.535"
        .Create
    End With

    Solid.Add "board:cross_arm_x", "board:cross_arm_y"
    ' Two lumped 50 ohm ports. Do not short either port with a parallel copper pin.
    With DiscretePort
        .Reset
        .PortNumber "1"
        .Type "SParameter"
        .Impedance "50.0"
        .SetP1 "False", "0", "-12", "0.0"
        .SetP2 "False", "0", "-12", "1.5"
        .LocalCoordinates "False"
        .Monitor "True"
        .Create
    End With

    With DiscretePort
        .Reset
        .PortNumber "2"
        .Type "SParameter"
        .Impedance "50.0"
        .SetP1 "False", "12", "0", "0.0"
        .SetP2 "False", "12", "0", "1.5"
        .LocalCoordinates "False"
        .Monitor "True"
        .Create
    End With

    ' Open boundaries + farfield monitor + frequency range
    With Boundary
        .Xmin "open"
        .Xmax "open"
        .Ymin "open"
        .Ymax "open"
        .Zmin "open"
        .Zmax "open"
    End With

    With Background
        .ApplyInAllDirections "True"
        .XminSpace "25"
    End With

    With Monitor
        .Reset
        .Name "farfield (f=4.8)"
        .Dimension "3D"
        .MonitorType "Farfield"
        .Frequency "4.8"
        .Create
    End With

    Solver.FrequencyRange "4.3", "5.3"

    With Solver
        .CalculationType "TD-S"
        .StimulationPort "All"
        .StimulationMode "All"
        .SteadyStateLimit "-30"
        .MeshAdaption "False"
    End With

    Solver.Start
End Sub
`;

const BAT = String.raw`@echo off
setlocal
title Novaa Antenna - Direct Desktop Link
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
    py -3 -u "%~dp0novaa_bridge.py"
) else (
    python -u "%~dp0novaa_bridge.py"
)
if errorlevel 1 echo Install Python 3.10+ or check whether port 8765 is already in use.
pause
`;
const SHELL = String.raw`#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
exec python3 -u ./novaa_bridge.py
`;

const GITIGNORE = `# Novaa Antenna Option A kit ignores — keeps your API keys & tokens private
config.local.json
.env
.env.local
*.pyc
__pycache__/
.DS_Store
Thumbs.db
novaa_results/*.tmp
`;

const CONFIG_JSON = `{
  "repo": "",
  "branch": "auto",
  "folder": "",
  "note": "Reserved for future use. Never put tokens in this file."
}
`;

const STARTER_FILES = [
  {
    name: "novaa_bridge.py",
    content: null, // Loaded from public/bridge/novaa_bridge.py at request time
  },
  { name: "START_HERE.bat", content: BAT.replace(/\r?\n/g, "\r\n") },
  { name: "START_HERE.sh", content: SHELL },
  { name: ".gitignore", content: GITIGNORE },
  { name: "config.json", content: CONFIG_JSON },
  { name: "option-a/models/patch_element_4p8ghz.m", content: SAMPLE_MATLAB },
  { name: "option-a/cst/build_cross_patch_4p8GHz.bas", content: CST_MACRO },
];

const README_MD = `# Novaa Antenna · Direct solver link (Option A)

Connect the Novaa Antenna website directly to your local MATLAB and CST installations. No account or AI key is required. Job files and scripts go to the local agent, not to an external solver service. You need licensed applications on this computer.

## Pair once per session

1. Unzip this kit on the same machine as your browser and solvers. Install Python 3.10+ compatible with the applications you use.
2. On Windows, open START_HERE.bat. On Linux or macOS, run bash START_HERE.sh. You can also use python novaa_bridge.py from this directory. Do not run as administrator.
3. In Novaa Antenna Studio, select Connect solvers. Enter the temporary pairing code from the terminal. Select Pair & connect. You may also choose either application individually. Allow local network access in the browser. If embedded, use a top-level browser tab.
4. Review the per-application result and open a connected solver. The web preview is an analytical estimate, not a solver measurement. Explicitly run a trusted script or project to get desktop results.
5. Keep the terminal open. Disconnect in the app to rotate the code or press Ctrl+C to stop the agent. Never share this code. Only pair a trusted site: it can run scripts on this computer. Reloading the website forgets the code; use the current one from the terminal to pair again.

The address defaults to http://127.0.0.1:8765. For another port, start python novaa_bridge.py --port 8766 and change the local address under Connection settings. The bridge only listens on this computer.

## MATLAB

- For an existing session, install the MATLAB Engine for Python matching your release and run matlab.engine.shareEngine in MATLAB before connecting. Share only the intended session. Novaa Antenna reuses a shared session or starts an engine. Windows also supports MATLAB COM via pywin32.
- Without an engine, put the MATLAB bin folder on PATH or set MATLAB_ROOT and reconnect. Batch ready means a real version probe succeeded and each job starts its own MATLAB process, not a persistent desktop session.
- Open Studio plots to reproduce the estimated response in base MATLAB. For a rectangular element solve, use the Antenna Toolbox template or option-a/models/patch_element_4p8ghz.m. It requires Antenna Toolbox. It is not the same model as the CST cross patch or a complete array. Script errors are not replaced by illustrative results.
- Use scripts which create new figures. Only new MATLAB figures from each run return to the browser. The local novaa_jobs directory contains individual job outputs.

## CST Studio Suite

- Use a Python version supported by CST. Install cst-studio-suite-link from the CST installation's Library/Python/repo/simple directory or set CST_ROOT to the installation directory. On Windows you can also install pywin32 for COM. Check your solver license.
- Select a trusted .cst in the browser (up to 256 MB) or give the absolute local path. The agent uses a job copy; a project with external dependencies may need to be packaged as a standalone project first. Use GHz for the project frequency units. Confirm the target monitor frequency and excitation.
- Read S11 (and S22 if present) directly from the result tree. A polar trace requires a compatible dB monitor export at the chosen frequency. Solver availability and export formats depend on your CST version.
- option-a/cst/build_cross_patch_4p8GHz.bas is starter geometry for a 90 mm board, 68 mm cross, 1.5 mm dielectric and two lumped feeds. Verify material, port and boundary definitions before using the results.

## Your files stay local

The bridge never uploads your scripts or projects anywhere. MATLAB and CST run on this computer; only the result figures and traces return to the website. Never paste tokens or passwords into config.json.

## Caches

Clear caches in the website refreshes Novaa Antenna's web caches and clears temporary solver previews. It does not erase your source files, desktop jobs, application settings, or saved projects. The app requests an HTTP cache reset in supported browsers.
`;

export function buildKitEntries(bridgePy: string): ZipEntry[] {
  const root = "Novaa_OptionA_Kit/";
  const entries: ZipEntry[] = [
    { name: root, content: "" },
    { name: root + "option-a/", content: "" },
    { name: root + "option-a/models/", content: "" },
    { name: root + "option-a/cst/", content: "" },
  ];
  for (const f of STARTER_FILES) {
    entries.push({
      name: root + f.name,
      content: f.content === null ? bridgePy : f.content,
    });
  }
  entries.push({ name: root + "README.md", content: README_MD });
  return entries;
}
