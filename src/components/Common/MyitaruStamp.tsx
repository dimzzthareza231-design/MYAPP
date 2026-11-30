import React, { useId } from 'react';

interface MyitaruStampProps {
  /** Unit penerbit di cincin bawah, mis. "KASIR", "INSTALASI FARMASI". */
  unit?: string;
  /** Kode verifikasi dokumen (ditampilkan kecil di tengah). */
  code?: string;
  size?: number;
  className?: string;
}

/** Cap (stempel) resmi MYITARU untuk dokumen cetak yang diterbitkan aplikasi. */
export const MyitaruStamp: React.FC<MyitaruStampProps> = ({ unit = 'DOKUMEN RESMI', code, size = 96, className = '' }) => {
  const id = useId().replace(/:/g, '');
  const color = '#1e3a8a';
  const shortCode = code ? code.replace(/^MYT-/, '').slice(-14) : '';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`Cap resmi MYITARU ${unit}`}
      className={`shrink-0 -rotate-[8deg] opacity-90 ${className}`}
    >
      <defs>
        <path id={`top-${id}`} d="M 16 60 A 44 44 0 0 1 104 60" />
        <path id={`bottom-${id}`} d="M 14 60 A 46 46 0 0 0 106 60" />
      </defs>
      <circle cx="60" cy="60" r="56" fill="none" stroke={color} strokeWidth="3" />
      <circle cx="60" cy="60" r="38" fill="none" stroke={color} strokeWidth="1.5" />
      <text fill={color} fontSize="11" fontWeight="800" letterSpacing="2" fontFamily="Arial, sans-serif">
        <textPath href={`#top-${id}`} startOffset="50%" textAnchor="middle">
          ★ MYITARU ★
        </textPath>
      </text>
      <text fill={color} fontSize="8.5" fontWeight="700" letterSpacing="1" fontFamily="Arial, sans-serif">
        <textPath href={`#bottom-${id}`} startOffset="50%" textAnchor="middle">
          {unit.toUpperCase()}
        </textPath>
      </text>
      <text x="60" y="58" textAnchor="middle" fill={color} fontSize="15" fontWeight="900" fontFamily="Arial, sans-serif">
        MYITARU
      </text>
      <text x="60" y="70" textAnchor="middle" fill={color} fontSize="6.5" fontWeight="700" fontFamily="Arial, sans-serif">
        TERVERIFIKASI QR
      </text>
      {shortCode && (
        <text x="60" y="80" textAnchor="middle" fill={color} fontSize="5.5" fontFamily="monospace">
          {shortCode}
        </text>
      )}
    </svg>
  );
};

export default MyitaruStamp;
