type MaintenanceSummary = {
  files: number;
  atLeast95: number;
  functionsOver150: number;
  filesWithFunctionOver1000: number;
  emptyCatches: number;
};

// Source file length is diagnostic. The existing limits apply to function spans.
export function meetsMaintenanceTargets(stats: MaintenanceSummary) {
  return (
    stats.files > 0 &&
    stats.atLeast95 === stats.files &&
    stats.functionsOver150 === 0 &&
    stats.filesWithFunctionOver1000 === 0 &&
    stats.emptyCatches === 0
  );
}
