// Probe metadata before attempting an upload. No overwrites, no downloading the image to verify.
export async function stageFile(file, allowCreate, create) {
  try {
    const [meta] = await file.getMetadata();
    return meta;
  } catch (error) {
    if (!allowCreate || Number(error.code) !== 404) throw error;
  }
  try {
    await create();
  } catch (error) {
    // A concurrent create is safe only if the caller's full metadata verification passes.
    if (Number(error.code) !== 412) throw error;
  }
  const [meta] = await file.getMetadata();
  return meta;
}
