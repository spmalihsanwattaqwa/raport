import React from 'react';

interface ExcelIconProps {
  className?: string;
}

/**
 * Crisp Microsoft Excel-style spreadsheet icon (emerald green workbook + X badge)
 * used in place of textual "Excel" labels across action buttons and controls.
 */
export const ExcelIcon: React.FC<ExcelIconProps> = ({ className = 'h-4 w-4' }) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Back spreadsheet sheet */}
      <rect x="7" y="2.5" width="14.5" height="19" rx="2.2" fill="#21A366" />
      <path d="M7 7.5H21.5M7 12H21.5M7 16.5H21.5M14.5 2.5V21.5" stroke="#107C41" strokeWidth="1.2" />
      <rect x="14.5" y="7.5" width="7" height="4.5" fill="#33C481" />
      <rect x="14.5" y="12" width="7" height="4.5" fill="#185C37" fillOpacity="0.45" />

      {/* Front dark green X tile */}
      <rect x="2.5" y="5.5" width="11.5" height="13" rx="2" fill="#107C41" stroke="#0B5A2F" strokeWidth="0.7" />
      <path
        d="M5.7 9.1L8.25 12L10.8 9.1M10.8 14.9L8.25 12L5.7 14.9"
        stroke="#FFFFFF"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
