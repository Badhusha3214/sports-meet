"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useMeet } from "@/components/meet-context";
import { useToast } from "@/components/toast";
import { Button, Card, Loading, PageHeader } from "@/components/ui";
import { logoUrl } from "@/lib/logo";

/** A QR code for the meet's public live page, to download or print for notice boards and the ground. */
export default function QrPage() {
  const { settings } = useMeet();
  const { ok, error } = useToast();
  const [png, setPng] = useState("");
  const url = settings && typeof window !== "undefined" ? `${window.location.origin}/live?m=${settings.slug}` : "";

  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: "M" }).then(setPng, error);
  }, [url, error]);

  if (!settings || !png) return <Loading />;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      ok("Link copied.");
    } catch {
      error("Couldn't copy. Select the link and copy it by hand.");
    }
  };

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="QR Code"
          description="Parents and schools scan this to see the live schedule, results and points table of your meet on their phones."
          actions={
            <>
              <a
                href={png}
                download={`${settings.slug}-qr.png`}
                className="inline-flex items-center rounded-md border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:border-ink/40"
              >
                Download PNG
              </a>
              <Button onClick={() => window.print()}>Print poster</Button>
            </>
          }
        />
      </div>

      <Card className="mx-auto max-w-xl text-center print:max-w-none print:border-0">
        {/* eslint-disable-next-line @next/next/no-img-element -- meet logos come from storage */}
        <img src={logoUrl(settings.logo_path)} alt="" className="mx-auto h-20 w-20 rounded-full object-contain" />
        <h2 className="mt-3 text-3xl font-bold uppercase leading-tight print:text-5xl">{settings.meet_name}</h2>
        <p className="mt-1 text-sm font-semibold uppercase tracking-[0.2em] text-muted">Scan for live results</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        <img src={png} alt={`QR code for ${url}`} className="mx-auto my-4 w-full max-w-sm print:max-w-md" />
        <button onClick={copy} className="break-all text-sm font-semibold text-brand underline-offset-2 hover:underline" title="Copy link">
          {url}
        </button>
      </Card>
    </>
  );
}
