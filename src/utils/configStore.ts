/**
 * Penyimpanan konfigurasi form sederhana (input tak-terkontrol) ke localStorage.
 *
 * Dipakai panel pengaturan bridging yang sebelumnya hanya menampilkan notifikasi
 * "disimpan" tanpa menyimpan apa pun. Nilai disimpan per perangkat/browser.
 */

const PREFIX = 'myitaru.config.';
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function fieldsOf(container: Element): Field[] {
  return Array.from(container.querySelectorAll<Field>('input, select, textarea')).filter(
    (el) => !(el instanceof HTMLInputElement && ['button', 'submit', 'file', 'password'].includes(el.type)),
  );
}

/** Cari elemen terdekat (dari tombol ke atas) yang berisi field form. */
function findContainer(from: Element): Element | null {
  let el: Element | null = from.parentElement;
  while (el && fieldsOf(el).length === 0) el = el.parentElement;
  return el;
}

/** Simpan semua field di panel tempat tombol berada. Mengembalikan jumlah field yang disimpan (0 = gagal). */
export function saveConfigFromButton(button: Element, key: string): number {
  const container = findContainer(button);
  if (!container) return 0;
  const values = fieldsOf(container).map((el) =>
    el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value,
  );
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ values, savedAt: new Date().toISOString() }));
    return values.length;
  } catch {
    return 0;
  }
}

/** Waktu simpan terakhir (ISO) atau null. */
export function configSavedAt(key: string): string | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) || 'null')?.savedAt ?? null;
  } catch {
    return null;
  }
}

const restored = new WeakSet<Element>();

/**
 * Callback ref: pulihkan nilai tersimpan ke field di dalam elemen saat pertama kali dipasang.
 * Contoh: `<div ref={restoreConfigRef('orthanc')}>`.
 */
export function restoreConfigRef(key: string) {
  return (el: HTMLElement | null) => {
    if (!el || restored.has(el)) return;
    restored.add(el);
    let saved: { values?: unknown[] } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(PREFIX + key) || 'null');
    } catch {
      return;
    }
    const values = saved?.values;
    if (!Array.isArray(values)) return;
    fieldsOf(el).forEach((field, i) => {
      const v = values[i];
      if (v === undefined) return;
      if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
        field.checked = Boolean(v);
      } else {
        field.value = String(v);
      }
    });
  };
}
