import { ArrowDown, Leaf, PackageCheck, Scale, Sprout } from "lucide-react";
import Image from "next/image";
import { About } from "@/components/about";
import logo from "./icon.svg";

const steps = [
  { title: "Origen", icon: Sprout, detail: "La finca, el productor y la fecha de cosecha identifican el origen del café." },
  { title: "Calidad", icon: Leaf, detail: "Las evaluaciones del grano reúnen mediciones de humedad, defectos y catación." },
  { title: "Inventario", icon: Scale, detail: "Las entradas y reservas indican cuántos kilos quedan disponibles en cada lote." },
  { title: "Entrega", icon: PackageCheck, detail: "El pedido vincula el café con su comprador y conserva el historial del lote." },
];

export default function Home() {
  return (
    <>
      <header className="border-b border-pine/10">
        <div className="frame flex h-19 items-center justify-between sm:h-22">
          <div className="flex items-center gap-1.5 font-serif text-2xl font-bold tracking-tight max-[360px]:text-xl sm:gap-2 sm:text-3xl">
            <Image src={logo} width={40} height={40} alt="" className="size-8 sm:size-10" />
            CaféTrack
          </div>
          <About />
        </div>
      </header>

      <main>
        <section aria-labelledby="intro" className="hero">
          <div className="frame">
            <div className="relative z-10 py-10 sm:py-14 lg:py-18">
              <p className="flex items-center gap-3 text-xs font-bold tracking-[0.16em] text-earth uppercase">
                <span className="h-px w-8 bg-current" />Trazabilidad del café
              </p>
              <h1 id="intro" className="mt-5 font-serif text-[clamp(min(14.5vw,3.4rem),6.4vw,6.25rem)] leading-[0.99] font-semibold tracking-[-0.045em]">
                Del origen a<br />
                <em className="font-medium text-leaf">la entrega.</em>
              </h1>
              <p className="mt-6 max-w-md text-base leading-relaxed text-ink sm:text-lg md:max-w-[min(42%,27rem)]">
                Conoce la historia de cada lote de café en grano, desde la finca donde se cosecha hasta las manos de quien lo compra.
              </p>
              <a
                href="#recorrido"
                className="mt-7 inline-flex min-h-13 items-center gap-4 rounded-full bg-pine px-6 font-semibold text-white transition-colors hover:bg-leaf"
              >
                Explorar el recorrido <ArrowDown size={19} aria-hidden />
              </a>
            </div>
          </div>
          <div className="landscape">
            <Image
              src="/finca.png"
              alt="Ilustración de una finca cafetera entre montañas andinas y ramas con cerezas maduras."
              fill
              sizes="(min-width: 768px) 65vw, 100vw"
              className="object-cover object-[70%_50%]"
              preload
            />
          </div>
        </section>

        <section id="recorrido" aria-labelledby="steps-title" tabIndex={-1} className="frame py-12 outline-none sm:py-15">
          <h2 id="steps-title" className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">El recorrido de un lote</h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(({ icon: Icon, title, detail }, index) => (
              <li key={title} className="grid grid-cols-[auto_1fr] gap-x-4 sm:block">
                <div className="row-span-2 flex items-center gap-4 self-start">
                  <span className="grid size-13 shrink-0 place-items-center rounded-full bg-mist">
                    <Icon aria-hidden strokeWidth={1.65} size={26} />
                  </span>
                  <span className="hidden h-px grow bg-pine/20 sm:block" />
                  <span aria-hidden className="hidden text-sm font-bold tracking-widest text-earth sm:block">0{index + 1}</span>
                </div>
                <h3 className="font-serif text-2xl font-semibold sm:mt-4">{title}</h3>
                <p className="mt-2 leading-relaxed text-ink">{detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="frame flex flex-wrap justify-between gap-2 border-t border-pine/15 py-7 text-sm text-ink">
        <span className="font-semibold">CaféTrack</span>
        <span>Proyecto universitario</span>
      </footer>
    </>
  );
}
