const MAP_URL = 'https://gta6art.com/'

export function LeonidaMap() {
  return (
    <section id="mapa" className="mt-5 scroll-mt-6 border-t border-cream/10 pt-5" aria-labelledby="mapa-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.22em] text-turquoise">Leonida</p>
          <h2 id="mapa-heading" className="font-display text-4xl font-black uppercase leading-none text-cream">
            Mapa
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-cream/70">
            Mapa de fans de GTA6MAP: Vice City, los Keys, Grassrivers, Port Gellhorn, Ambrosia y Mount Kalaga. Los lugares salen de gtadb.org (CC BY 4.0).
          </p>
        </div>
        <a href={MAP_URL} target="_blank" rel="noreferrer" className="text-sm font-bold text-turquoise hover:text-cream">
          Abrir en grande
        </a>
      </div>
      <iframe
        title="Mapa interactivo de Leonida"
        src={MAP_URL}
        className="h-[70vh] min-h-[28rem] w-full border border-cream/15 bg-ink"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
      <p className="mt-2 text-[10px] leading-relaxed text-cream/40">
        Proyecto independiente, no afiliado a Rockstar Games ni a Take-Two. El dibujo del mapa en esa página es de Rockstar Games.
      </p>
    </section>
  )
}
