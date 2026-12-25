export async function uploadDocumentImage(projectId: string, file: File) {
  if (file.size > 6 * 1024 * 1024) throw new Error('图片不能超过 6 MiB');
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('无法读取图片'));
    reader.onerror = () => reject(new Error('无法读取图片'));
    reader.readAsDataURL(file);
  });
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/assets`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image }),
    },
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(payload?.error ?? `图片上传失败（${response.status}）`);
  }
  const result = (await response.json()) as { path?: string };
  if (!result.path) throw new Error('图片上传失败');
  return result.path;
}
