import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, ShieldCheck } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { odinaAlert } from '@/lib/odina-dialog';
import { collectBusinessBackup, downloadBusinessBackup, BACKUP_ENTITIES } from '@/lib/read-only-backup';

export default function BusinessBackupPanel({ user }) {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState('');

  const activeDownload = useRef(null);
  useEffect(() => {
    setExporting(false);
    setProgress('');
    return () => {
      activeDownload.current?.abort();
      activeDownload.current = null;
    };
  }, [user?.id, user?.role, user?.active]);

  if (user?.role !== 'admin' || user?.active === false) return null;

  const download = async () => {
    if (activeDownload.current) return;
    const controller = new AbortController();
    activeDownload.current = controller;
    setExporting(true);
    setProgress('Boshlanmoqda…');
    try {
      // The SDK enforces each entity's admin-only read rules. Never use a
      // privileged service-role endpoint or transmit the archive elsewhere.
      const archive = await collectBusinessBackup(base44.entities, {
        signal: controller.signal,
        onProgress: ({ name, index, total }) => setProgress(`${index + 1}/${BACKUP_ENTITIES.length} · ${name} · ${total.toLocaleString()} ta yozuv`),
      });
      if (controller.signal.aborted) return;
      const filename = downloadBusinessBackup(archive);
      await odinaAlert(`${archive.total.toLocaleString()} ta yozuv tayyor. Yuklanayotgan fayl — ${filename}`);
    } catch (error) {
      if (controller.signal.aborted) return;
      void odinaAlert(`Zaxira yaratilmadi: ${error?.message || error}. To‘liq bo‘lmagan fayl yuklanmadi.`);
    } finally {
      if (activeDownload.current === controller) {
        activeDownload.current = null;
        setExporting(false);
        setProgress('');
      }
    }
  };

  return (
    <section className="odina-panel rounded-2xl bg-card border border-border premium-shadow p-5 space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-5 h-5 text-brand-ink" />
        <h2 className="font-display text-lg font-bold">Barcha filiallar bo‘yicha eksport</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Barcha sanalar va filiallarning savdolari, to‘lovlari, qoldiqlari, ombor harakatlari, qarzlari va boshqa biznes yozuvlari bitta JSON faylga yuklanadi.
      </p>
      <p className="text-xs text-muted-foreground">
        Eksport davomida savdo qilish mumkin. Yangi savdolar keyingi nusxaga kiradi. Rasmlar havola sifatida saqlanadi. Faylda mijozlar va moliyaviy ma’lumotlar bor. Uni maxfiy saqlang.
      </p>
      {progress && <p role="status" className="text-sm text-brand-ink">{progress}</p>}
      <Button type="button" onClick={download} disabled={exporting} className="min-h-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary-strong">
        {exporting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Download className="w-4 h-4 mr-2" />}
        {exporting ? 'Zaxira tayyorlanmoqda…' : 'Barcha ma’lumotlarni yuklab olish'}
      </Button>
    </section>
  );
}
