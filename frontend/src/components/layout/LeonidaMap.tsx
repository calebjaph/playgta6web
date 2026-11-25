const MAP_URL = 'https://gta6art.com/'

const regions = [
  { name: 'Vice City', description: 'Playas urbanas, edificios art déco y vida nocturna en la costa de Leonida.' },
  { name: 'Leonida Keys', description: 'Islas unidas por puentes, con marinas y carreteras frente al mar.' },
  { name: 'Grassrivers', description: 'Humedales y canales que puedes recorrer fuera de la ciudad.' },
  { name: 'Port Gellhorn', description: 'Una localidad costera de moteles y antiguas atracciones de carretera.' },
  { name: 'Ambrosia', description: 'Una ciudad industrial en el interior del estado.' },
  { name: 'Mount Kalaga', description: 'Un parque nacional de bosques y caminos de montaña.' },
]

export function LeonidaMap() {
  return (
    <section id="mapa" className="mt-5 scroll-mt-6 border-t border-cream/10 pt-5" aria-labelledby="mapa-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="mapa-heading" className="font-display text-4xl font-black uppercase leading-none text-cream">
            Mapa de Leonida en GTA 6
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-cream/70">
            Ubica refugios, tiendas y gasolineras con los filtros del mapa interactivo. Acércate a Vice City o sigue la carretera hacia las islas, los humedales y las montañas.
          </p>
        </div>
        <a href={MAP_URL} target="_blank" rel="noreferrer" className="text-sm font-bold text-turquoise hover:text-cream">
          Abrir mapa interactivo
        </a>
      </div>
      <iframe
        title="Mapa interactivo de Leonida y Vice City en GTA 6"
        src={MAP_URL}
        className="h-[70vh] min-h-[28rem] w-full border border-cream/15 bg-ink"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
      <p className="mt-2 text-xs leading-relaxed text-cream/60">
        Mapa de la comunidad GTA6MAP. Los datos de lugares proceden de{' '}
        <a href="https://gtadb.org/" className="underline underline-offset-2 hover:text-turquoise">GTADB</a>{' '}
        bajo licencia{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" className="underline underline-offset-2 hover:text-turquoise">CC BY 4.0</a>.
      </p>
      <h3 className="mt-6 font-display text-2xl font-bold text-cream">Regiones de Leonida</h3>
      <dl className="mt-3 grid gap-x-6 gap-y-4 border-y border-cream/10 py-4 sm:grid-cols-2 lg:grid-cols-3">
        {regions.map(({ name, description }) => (
          <div key={name}>
            <dt className="text-sm font-bold text-turquoise">{name}</dt>
            <dd className="mt-1 text-sm leading-relaxed text-cream/70">{description}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
