import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export function validatePowerPlatformSolution(projectRoot = DEFAULT_ROOT) {
  const solRoot = path.join(projectRoot, 'power-platform', 'solution', 'src');
  const checks = [];
  const errors = [];

  const assertFile = (relPath) => {
    const full = path.join(solRoot, relPath);
    if (!fs.existsSync(full)) {
      errors.push(`Missing required solution file: ${relPath}`);
      return null;
    }
    checks.push(`Verified file exists: ${relPath}`);
    return full;
  };

  // 1. Solution.xml & Customizations.xml
  const solXmlPath = assertFile('Other/Solution.xml');
  const custXmlPath = assertFile('Other/Customizations.xml');

  if (solXmlPath) {
    const solXml = fs.readFileSync(solXmlPath, 'utf8');
    if (!solXml.includes('<UniqueName>ProcureFlowGovernance</UniqueName>')) {
      errors.push('Solution.xml missing UniqueName ProcureFlowGovernance');
    }
    const envMatches = [...solXml.matchAll(/<RootComponent type="380" schemaName="([^"]+)"/g)];
    for (const m of envMatches) {
      assertFile(`environmentvariabledefinitions/${m[1]}/environmentvariabledefinition.xml`);
    }
    checks.push(`Verified ${envMatches.length} environment variable definitions`);
  }

  if (custXmlPath) {
    const custXml = fs.readFileSync(custXmlPath, 'utf8');
    const wfMatches = [...custXml.matchAll(/<JsonFileName>\/([^<]+)<\/JsonFileName>/g)];
    for (const m of wfMatches) {
      const wfPath = assertFile(m[1]);
      if (wfPath) {
        const wf = JSON.parse(fs.readFileSync(wfPath, 'utf8'));
        const def = wf?.properties?.definition;
        if (!def || !def.$schema?.includes('Microsoft.Logic/schemas')) {
          errors.push(`${m[1]} missing valid Microsoft.Logic workflow $schema`);
        }
        if (!def?.triggers || Object.keys(def.triggers).length === 0) {
          errors.push(`${m[1]} must define at least one trigger`);
        }
        if (!def?.actions || Object.keys(def.actions).length === 0) {
          errors.push(`${m[1]} must define actions`);
        }
        checks.push(`Validated Power Automate workflow schema: ${m[1]}`);
      }
    }
  }

  // 2. OpenAPI 2.0 Custom Connector
  const swaggerPath = assertFile('Connectors/ProcureFlowAPI/apiDefinition.swagger.json');
  assertFile('Connectors/ProcureFlowAPI/apiProperties.json');
  if (swaggerPath) {
    const swagger = JSON.parse(fs.readFileSync(swaggerPath, 'utf8'));
    if (swagger.swagger !== '2.0') {
      errors.push('Custom connector OpenAPI spec must use Swagger 2.0');
    }
    if (!swagger.securityDefinitions?.oauth2_client_credentials || !swagger.securityDefinitions?.api_key_auth) {
      errors.push('Custom connector must define both OAuth2 and API Key securityDefinitions');
    }
    const requiredPaths = [
      '/api/v1/cost-centers',
      '/api/v1/requests',
      '/api/v1/requests/validate',
      '/api/v1/requests/{id}',
      '/api/v1/requests/{id}/decide',
      '/api/v1/flows/reconcile'
    ];
    for (const p of requiredPaths) {
      if (!swagger.paths?.[p]) errors.push(`Swagger spec missing path: ${p}`);
    }
    checks.push(`Validated Custom Connector Swagger 2.0 (${Object.keys(swagger.paths || {}).length} endpoints)`);
  }

  // 3. Canvas App Manifest & Screens
  const manifestPath = assertFile('CanvasApps/ProcureFlowCanvas/CanvasManifest.json');
  assertFile('CanvasApps/ProcureFlowCanvas/Src/App.fx.yaml');
  if (manifestPath) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const screens = manifest.ScreenOrder || [];
    if (screens.length < 3) {
      errors.push('CanvasManifest.json must declare at least 3 screens');
    }
    for (const screen of screens) {
      const fxPath = assertFile(`CanvasApps/ProcureFlowCanvas/Src/${screen}.fx.yaml`);
      if (fxPath) {
        const content = fs.readFileSync(fxPath, 'utf8');
        if (!content.startsWith(`${screen} As screen:`)) {
          errors.push(`${screen}.fx.yaml must start with '${screen} As screen:'`);
        }
      }
    }
    checks.push(`Validated Canvas App manifest & ${screens.length} Power Fx screen files`);
  }

  return { ok: errors.length === 0, checks, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = validatePowerPlatformSolution();
  for (const c of result.checks) console.log(`✓ ${c}`);
  if (!result.ok) {
    for (const e of result.errors) console.error(`✗ ${e}`);
    process.exit(1);
  }
  console.log(`\nPower Platform solution validation passed (${result.checks.length} checks).`);
}
