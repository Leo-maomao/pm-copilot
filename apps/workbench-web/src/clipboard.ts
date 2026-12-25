/**
 * Copy text to the clipboard. Plain HTTP pages opened over the LAN are not
 * secure contexts and have no `navigator.clipboard`, so fall back to the
 * legacy selection copy there.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path below.
    }
  }
  const scratch = document.createElement('textarea');
  scratch.value = text;
  scratch.setAttribute('readonly', '');
  scratch.style.position = 'fixed';
  scratch.style.insetBlockStart = '-1000px';
  scratch.style.opacity = '0';
  document.body.append(scratch);
  scratch.select();
  scratch.setSelectionRange(0, scratch.value.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    scratch.remove();
  }
}
