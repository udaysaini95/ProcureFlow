# Power Platform Developer Environment Import Guide

You can run the full system locally in seconds (`npm start`), **and** you can also deploy the unpacked Power Platform solution under `power-platform/solution/src/` into a free **Microsoft Power Apps Developer Plan** environment.

## Prerequisites
1. Microsoft Power Platform CLI (`pac`) installed (`winget install Microsoft.PowerAppsCLI` or VS Code Power Platform Tools extension).
2. A Power Platform environment (free Developer Plan at `powerapps.microsoft.com/developerplan`).
3. A public HTTPS tunnel (e.g., Dev Tunnels or ngrok) forwarding to `http://localhost:3000` if connecting cloud Power Automate to your local API.

## Step 1: Authenticate `pac` CLI
```powershell
pac auth create --environment "<YOUR_ENV_URL>"
pac org who
```

## Step 2: Pack Unmanaged / Managed Solution from Git Source
```powershell
# Pack the Canvas App source (.fx.yaml) if modifying screens
pac canvas pack `
  --sources power-platform/solution/src/CanvasApps/ProcureFlowCanvas `
  --msapp power-platform/dist/ProcureFlowCanvas.msapp

# Pack the full Solution (Workflows + Connector + Env Vars + Manifest)
pac solution pack `
  --folder power-platform/solution/src `
  --zipfile power-platform/dist/ProcureFlowGovernance_unmanaged.zip `
  --packagetype Unmanaged
```

## Step 3: Import & Bind Connection References
```powershell
pac solution import `
  --path power-platform/dist/ProcureFlowGovernance_unmanaged.zip `
  --publish-changes
```
In the Power Apps Maker Portal (`make.powerapps.com`):
1. Set Environment Variable `pf_ApiBaseUrl` to your API HTTPS endpoint.
2. Create connections for `pf_shared_procureflowapi`, `pf_shared_approvals`, and `pf_shared_teams`.
3. Turn on the 3 Cloud Flows and launch **ProcureFlowCanvas**.
