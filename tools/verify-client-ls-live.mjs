// Only run as a child of an explicitly authorized desktop host.
// No CLI, model fallback, message submission, session creation or credential inspection.
const report = {
  checkedAt: new Date().toISOString(),
  backend: 'client-ls',
  stage: 'load',
  connected: false,
  modelCount: 0,
  passed: false,
};

async function verify() {
  const runner = await import('../.runtime-ts/src/client-ls-runner.js');
  report.stage = 'authorization';
  const status = runner.getClientLsHostStatus();
  // A caller-supplied transport could be a test double. Do not certify it as a live desktop.
  if (!status.configured || status.source !== 'environment') {
    report.error = status.source === 'invalid' ? 'invalid_host' : 'desktop_host_authorization_required';
    return;
  }
  report.stage = 'workspace';
  const endpoint = await runner.discoverClientLanguageServer({ force: true });
  if (endpoint?.source !== 'explicit-host') {
    report.error = 'workspace_probe_failed';
    return;
  }
  report.connected = true;
  report.stage = 'catalog';
  // Keep the catalog request bound to the same verified host and bypass cached entries.
  const { fetchClientCascadeModelCatalog } =
    await import('../.runtime-ts/src/client-ls/model-catalog-and-bootstrap.js');
  const { models } = await fetchClientCascadeModelCatalog(endpoint, { force: true });
  report.modelCount = new Set(models.map(m => m.id?.trim()).filter(Boolean)).size;
  if (!report.modelCount) {
    report.error = 'live_catalog_unavailable';
    return;
  }
  report.stage = 'passed';
  report.passed = true;
}

if (process.argv.includes('--live')) {
  try {
    await verify();
  } catch {
    // Transport errors can include private endpoint details.
    report.error = 'verification_failed';
  }
} else {
  report.error = 'live_flag_required';
}
if (!report.passed) process.exitCode = 1;
console.log(JSON.stringify(report, null, 2));
