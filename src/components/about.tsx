"use client";

import { ArrowUpRight, X } from "lucide-react";
import { useRef } from "react";

export function About() {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline hover:underline-offset-4 max-[360px]:text-xs sm:text-base"
      >
        Sobre CaféTrack <ArrowUpRight size={18} aria-hidden />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="about-title"
        className="m-auto w-[min(90vw,30rem)] rounded-2xl bg-paper p-7 text-pine shadow-xl backdrop:bg-black/50 sm:p-10"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="about-title" className="font-serif text-3xl font-semibold">Sobre CaféTrack</h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => dialog.current?.close()}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-mist hover:bg-pine hover:text-white"
          >
            <X aria-hidden />
          </button>
        </div>
        <p className="mt-6 leading-7">
          CaféTrack es un proyecto universitario de trazabilidad del café en grano.
          Su objetivo es que distribuidores y compradores puedan conocer la historia de cada lote.
        </p>
        <p className="mt-4 leading-7">
          Esta primera versión presenta el recorrido. El registro de lotes y la gestión de pedidos se habilitarán en futuras etapas.
        </p>
      </dialog>
    </>
  );
}
