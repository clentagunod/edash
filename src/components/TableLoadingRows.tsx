import type { CSSProperties } from 'react';
import { skeletonCellWidth } from '../lib/loading-placeholders';

export interface TableLoadingRowsProps {
  columns: number;
  label: string;
  rows?: number;
}

/**
 * React version of lib/loading-placeholders `tableLoadingRows`: a status row
 * plus placeholder rows sized to the table's columns. Render inside <tbody>.
 */
export default function TableLoadingRows({ columns, label, rows = 6 }: TableLoadingRowsProps) {
  const columnCount = Math.max(1, Math.floor(columns) || 1);
  return (
    <>
      <tr className="table-loading-status">
        <td colSpan={columnCount} className="state-row state-row--loading">
          <span role="status"><span className="inline-spinner" aria-hidden="true" />{label}</span>
        </td>
      </tr>
      {Array.from({ length: Math.max(0, rows) }, (_, row) => (
        <tr key={row} className="table-skeleton-row" aria-hidden="true" style={{ '--skeleton-row': row } as CSSProperties}>
          {Array.from({ length: columnCount }, (_, column) => (
            <td key={column}><span className="skeleton skeleton-text" style={{ width: `${skeletonCellWidth(row, column)}%` }} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}
