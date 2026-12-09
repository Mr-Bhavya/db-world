export async function runDownloadBatch(ids, action) {
  const failures = [];
  for (const id of ids) {
    try {
      await action(id);
    } catch (error) {
      failures.push({ id, error });
    }
  }
  if (failures.length) {
    throw new AggregateError(failures.map(item => item.error),
      `${failures.length} download action(s) could not be completed. ${failures[0].error?.message || 'Try again from the download card.'}`);
  }
}
