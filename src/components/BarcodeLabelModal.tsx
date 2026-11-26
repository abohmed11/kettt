import React, { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { Product } from '../types';
import { useSettings } from '../context/SettingsContext';
import { formatMoney, getBarcodeBars } from '../utils/format';
import { NumericInput } from './NumericInput';

interface BarcodeLabelModalProps {
  product: Product | null;
  onClose: () => void;
}

export const BarcodeLabelModal: React.FC<BarcodeLabelModalProps> = ({ product, onClose }) => {
  const { settings } = useSettings();
  const [copies, setCopies] = useState(6);

  if (!product) return null;
  const bars = getBarcodeBars(product.barcode);
  const totalWidth = bars.reduce((s, w) => s + w * 2, 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <h3 className="font-bold text-slate-900">طباعة ملصقات الباركود</h3>
          <div className="flex items-center gap-3">
            <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <span>عدد الملصقات:</span>
              <NumericInput
                allowDecimal={false}
                min={1}
                max={48}
                emptyFallback={6}
                value={copies}
                onValueChange={setCopies}
                className="w-16 px-2 py-1 border border-slate-300 rounded text-center font-mono-num"
              />
            </label>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الملصقات</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 bg-slate-100 max-h-[70vh] overflow-y-auto">
          <div id="printable-area" className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white p-4 rounded-lg">
            {Array.from({ length: copies }).map((_, idx) => {
              let xPos = 0;
              return (
                <div
                  key={idx}
                  className="border border-dashed border-slate-300 rounded p-2.5 text-center flex flex-col items-center justify-between bg-white"
                >
                  <p className="text-[10px] font-bold text-slate-600 truncate w-full">{settings.storeName}</p>
                  <p className="text-xs font-bold text-slate-900 truncate w-full my-0.5">{product.name}</p>
                  <svg
                    viewBox={`0 0 ${totalWidth} 36`}
                    className="w-full max-w-[140px] h-9 my-1"
                    aria-label={product.barcode}
                  >
                    {bars.map((w, bIdx) => {
                      const widthPx = w * 2;
                      const currentX = xPos;
                      xPos += widthPx;
                      if (bIdx % 2 === 0) {
                        return <rect key={bIdx} x={currentX} y={0} width={widthPx} height={36} fill="#0f172a" />;
                      }
                      return null;
                    })}
                  </svg>
                  <p className="text-[10px] font-mono-num tracking-widest text-slate-700">{product.barcode}</p>
                  <p className="text-xs font-extrabold font-mono-num text-slate-950 mt-0.5">
                    {formatMoney(product.retailPrice, settings)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
