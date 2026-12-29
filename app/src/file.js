export const quiet = () => {};
export const PART = 3 * 256 * 1024; // кратно трём, чтобы куски base64 складывались в один файл
export const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
