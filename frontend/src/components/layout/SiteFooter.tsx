export function SiteFooter() {
  return (
    <footer className="border-t border-cream/10 py-8">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
        <div>
          <p className="font-display text-2xl font-black uppercase leading-none tracking-[0.04em] text-cream">
            Vice City <span className="text-pink">/ VI</span>
          </p>
          <p className="mt-2 font-sans text-[0.56rem] font-bold uppercase tracking-[0.18em] text-cream/35">
            Costa Roja · Sala privada entre amigos
          </p>
        </div>
        <p className="max-w-xl text-[10px] leading-relaxed text-cream/35">
          Experiencia privada independiente, no afiliada ni patrocinada por Rockstar Games o Take-Two
          Interactive. Los pagos por turnos se verifican en la sala.
        </p>
        <p className="shrink-0 font-sans text-[0.56rem] font-bold uppercase tracking-[0.16em] text-cream/30">
          © {new Date().getFullYear()} Private Lobby
        </p>
      </div>
    </footer>
  )
}
