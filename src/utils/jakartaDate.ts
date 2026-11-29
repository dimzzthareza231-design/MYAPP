export function jakartaDate(date: Date = new Date()): string {
  return date.toISOString().split('T')[0];
}

export function getJakartaDateString(date: Date = new Date()): string {
  return date.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' });
}

export function getJakartaTimeString(date: Date = new Date()): string {
  return date.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
}

export function formatJakartaDate(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric' });
}
