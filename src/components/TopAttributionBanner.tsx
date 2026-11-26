import React from 'react';
import { PhoneCall, ShieldCheck } from 'lucide-react';

export const TopAttributionBanner: React.FC = () => {
  return (
    <div className="no-print w-full bg-slate-900 text-white border-b border-slate-800 px-4 py-2 flex items-center justify-center gap-3 text-sm font-semibold tracking-wide shrink-0 z-50">
      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
      <span>تم تطوير بواسطه بشمهندس محمد حمدي 01103960236</span>
      <PhoneCall className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    </div>
  );
};
