export async function uploadDocumentImage(projectId: string, file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error('图片不能超过 4 MiB');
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
  if (!response.ok) throw new Error('图片上传失败');
  const result = (await response.json()) as { path?: string };
  if (!result.path) throw new Error('图片上传失败');
  return result.path;
}
