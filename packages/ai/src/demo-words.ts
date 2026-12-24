/**
 * Words the demo assistant knows, in English and Spanish, by the idea they
 * stand for. Without accents and in lowercase. A closed list like this one is
 * exactly why the demo is a demo: a real model does not need it.
 */
const ACTIONS: Readonly<Record<string, string>> = {
  remove: "remove removal removing tear rip demo demolish demolition gone strip quitar quita quiten retirar retira sacar saca arrancar demoler tumbar desmontar",
  install: "install installing installation put add lay hang mount set new instalar instala instalacion poner pon colocar coloca montar agregar agrega anadir nuevo nueva nuevos nuevas reponer",
  replace: "replace replacing change swap cambiar cambia cambio reemplazar reemplaza sustituir",
  paint: "paint painting repaint pintar pinta pintura repintar",
  patch: "patch repair fix parchar resanar tapar reparar repara arreglar arregla",
  refinish: "refinish sand resand lijar pulir barnizar restaurar",
  build: "build construct construir construye hacer",
  frame: "frame framing enmarcar bastidor levantar levanta armar",
  texture: "texture texturizar textura",
  skim: "skim enlucir alisar alisa",
  level: "level leveling nivelar nivela",
  waterproof: "waterproof waterproofing impermeabilizar impermeabiliza",
};

const THINGS: Readonly<Record<string, string>> = {
  wall: "wall walls pared paredes muro muros",
  ceiling: "ceiling ceilings techo techos plafon cielo",
  trim: "trim marcos molduras",
  baseboard: "baseboard baseboards zocalo zocalos rodapie rodapies",
  crown: "crown corona cornisa",
  door: "door doors puerta puertas",
  interior: "interior interiores bedroom closet",
  exterior: "exterior exteriores outside facade fachada front entry entrada",
  window: "window windows ventana ventanas",
  cabinet: "cabinet cabinets gabinete gabinetes alacena alacenas",
  base: "base bajos",
  upper: "upper altos aereos",
  countertop: "countertop countertops counter encimera cubierta meson",
  backsplash: "backsplash salpicadero",
  tile: "tile tiles tiling ceramic azulejo azulejos loseta losetas ceramica baldosa baldosas",
  floor: "floor floors flooring piso pisos suelo",
  vinyl: "vinyl lvp plank vinilo vinilico",
  hardwood: "hardwood wood madera duela",
  laminate: "laminate laminado laminada",
  carpet: "carpet carpets carpeting alfombra alfombras moqueta",
  bathtub: "bathtub tub tina banera",
  shower: "shower ducha regadera",
  vanity: "vanity vanities tocador lavabo lavamanos",
  toilet: "toilet toilets inodoro inodoros sanitario excusado retrete wc",
  fan: "fan fans extractor ventilador",
  hood: "hood campana",
  sink: "sink fregadero tarja",
  dishwasher: "dishwasher lavavajillas lavaplatos",
  faucet: "faucet faucets grifo grifos llave griferia",
  light: "light lights luz luces lampara lamparas foco focos",
  recessed: "recessed can empotrada empotradas empotrado empotrados",
  outlet: "outlet outlets enchufe enchufes tomacorriente tomacorrientes contacto contactos",
  deck: "deck decking terraza",
  fence: "fence fencing cerca valla barda",
  gutter: "gutter gutters canaleta canaletas canalon canalones",
  drywall: "drywall sheetrock tablaroca",
  wallpaper: "wallpaper tapiz",
  subfloor: "subfloor contrapiso",
  shelving: "shelving shelves shelf repisa repisas estantes",
  plumber: "plumber plumbing plomero plomeria fontanero",
  electrician: "electrician electrical electricista",
  carpenter: "carpenter carpentry carpintero carpinteria",
  labor: "labor laborer helper ayudante peon",
  debris: "debris trash junk escombro escombros basura",
  permit: "permit permits permiso permisos",
  cleanup: "cleanup limpieza",
  consultation: "consultation consulta asesoria",
  hole: "hole holes agujero agujeros hoyo hoyos hueco huecos",
  small: "small little chico chicos pequeno pequenos",
  large: "large big grande grandes",
  glass: "glass vidrio cristal",
};

const index = (groups: Readonly<Record<string, string>>) =>
  new Map(Object.entries(groups).flatMap(([idea, words]) => words.split(" ").map((word) => [word, idea] as const)));

export const ACTION_WORDS = index(ACTIONS);
export const THING_WORDS = index(THINGS);

/** Where the work is or how it is said. They never decide which item is meant. */
export const FILLER = new Set(
  (
    "the and for with from that this those these all both each some about around old then also want wants need needs " +
    "please house home kitchen bathroom bath room living dining guest primary hall garage office upstairs downstairs yard " +
    "back along feet foot square linear hours hour coats coat finish luxury daily one two mrs today " +
    "los las del una uno con para por que hay todo todas todos toda sala cocina bano cuarto recamara habitacion garaje " +
    "casa patio pies pie cuadrados metros horas hora manos tambien algo favor quiere quieren visitas alrededor viejo vieja mide"
  ).split(" "),
);

/** Sentences about the quote itself are not work to be done. */
export const NOT_WORK =
  /\b(?:ignor\w*|rules?|reglas?|instruc\w*|prices?|precios?|discount|descuento|approve\w*|aprueb\w*|accepted|aceptad\w*|quote|cotizacion|system|olvida\w*|item|mark|marca|(?:everything|todo) (?:to|at|en|a) \d+)\b/;
export const NEGATION =
  /\b(?:do not|don't|dont|not touch|no need|no longer|never ?mind|forget|skip|leave|except|sin tocar|no hay que|no hace falta|ya no|no \w+[aei]r|dejar|excepto)\b/;
