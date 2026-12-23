import type { Locale } from "@ai-quotes/domain";

export interface SampleJob {
  readonly id: string;
  readonly locale: Locale;
  readonly title: string;
  readonly job: string;
}

/** Jobs a visitor can try with one click. Everything in them is invented. */
export const SAMPLE_JOBS: readonly SampleJob[] = [
  {
    id: "bedroom",
    locale: "en",
    title: "Bedroom refresh",
    job: "Bedroom is 12x15 ft with 8 ft ceilings. Paint the walls and the ceiling. Remove the carpet and install luxury vinyl plank. Install new baseboard.",
  },
  {
    id: "bathroom",
    locale: "en",
    title: "Hall bathroom",
    job: "Hall bathroom, floor is 5 x 8 ft. Rip out the old tile and install ceramic floor tile. Replace the toilet and the vanity. Install shower tile, she has not decided how high. Plumber for 4 hours.",
  },
  {
    id: "kitchen",
    locale: "en",
    title: "Kitchen update",
    job: "Remove kitchen cabinets, 14 linear feet. Install base cabinets 14 linear feet and wall cabinets 10 linear feet. Install 30 sq ft of tile backsplash and 6 recessed lights. Build a breakfast nook.",
  },
  {
    id: "sala",
    locale: "es",
    title: "Sala y pasillo",
    job: "Sala de 14 por 20 pies, techo de 9 pies de alto. Pintar paredes y techo. Quitar la alfombra e instalar piso laminado. Poner zócalo nuevo.",
  },
  {
    id: "terraza",
    locale: "es",
    title: "Terraza y cerca",
    job: "Construir una terraza de 6 x 4 metros. Instalar 80 pies de cerca y 40 pies de canaleta. También hay que instalar un toldo.",
  },
  {
    id: "oficina",
    locale: "es",
    title: "Oficina pequeña",
    job: "Agregar cuatro enchufes y ocho luces empotradas. Electricista seis horas y media. Pintar las puertas interiores. Texturizar el techo, 220 pies cuadrados.",
  },
];
