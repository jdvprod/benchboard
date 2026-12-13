/** The work-duty guide (FloorCall Live, #/work or #/t/CODE/work): for players refereeing, scoring and line judging at a
 *  club tournament. Each job step by step, the referee's hand signals and the line judge's flag signals. Signals follow
 *  the standard international ones that USA Volleyball uses; the head referee and the event's rules come first. */
import type { MouseEvent } from "react";
import { getLang, tr } from "../lib/i18n";

interface Job { id: string; h: string; lead: string; before: string[]; during: string[]; after?: string[] }
interface G { title: string; lead: string; jobs: Job[]; sigH: string; sigLead: string; sigs: [string, string][]; flagH: string; flagLead: string; flags: [string, string][]; tipsH: string; tips: string[]; note: string }

const EN: G = {
  title: "Work duty: a guide for players",
  lead: "Between matches your team runs another match on your court. Here's what each job does, what to watch, and the signals. The head referee is in charge: if you're unsure, ask them before the match starts.",
  jobs: [
    { id: "r2", h: "Down ref (second referee)", lead: "On the floor at the net post, across from the head referee's stand. You watch the net and the center line, and you run subs and timeouts.",
      before: ["Get both lineup sheets from the scorekeeper. Before each serve, check that the receiving team is lined up in its order (front row in front of its back row, left of right, as written).", "Agree with the head referee on who watches what. Usually you take the net on your side, the center line and the antenna nearest you."],
      during: ["Move along the sideline with the ball so you can see under and along the net.", "Whistle and signal faults that are yours: a player touching the net, a foot fully across the center line, the ball touching your antenna or crossing outside it.", "Whistle and grant timeouts and subs when a coach asks (only when the ball is dead). Signal it, check with the scorekeeper, then let play go on.", "After each rally, look at the scorekeeper: the score sheet and the scoreboard should agree before the next serve."],
      after: ["Check the score sheet with the scorekeeper at the end of each set.", "Collect the ball and the lineup sheets for the next set."] },
    { id: "score", h: "Scorekeeper", lead: "You keep the official score sheet. It decides disputes, so neat and right beats fast.",
      before: ["Write both teams' starting lineups in serve order from the lineup sheets, and note which team serves first.", "Write down the libero for each team."],
      during: ["Mark every point as it's scored, for the right team, and track who is serving: when a team wins the serve back, the next player in its order serves.", "Record each sub (number in, number out) and keep count; tell the down ref if a team is out of subs or a sub isn't legal.", "Record each timeout. Most events allow two per team per set.", "If the wrong player serves, tell the down ref right away."],
      after: ["At the end of the set, write the final score and the time, and draw a line through unused boxes.", "Both teams' coaches or captains may need to sign at the end of the match; follow the event's sheet."] },
    { id: "libero", h: "Libero tracker", lead: "You write down every time the libero comes in or goes out. Libero swaps don't count as subs, so they're easy to get wrong.",
      before: ["Get the starting lineups from the scorekeeper and note each team's libero number."],
      during: ["Each time the libero comes in, write which player went out. When the libero leaves, it must be for that same player.", "There must be a completed rally between the libero going out and coming back in.", "In most club play the libero may serve in one spot of the rotation. Write it down if they do, and flag a second spot.", "If something isn't legal, tell the down ref before the next serve."] },
    { id: "lines", h: "Line judges", lead: "You stand at a corner of the court with a flag and call the line nearest you: in, out, touched.",
      before: ["Usually two judges, on opposite corners, about 1 to 3 meters back from the corner. Each one watches the end line and the sideline on their right.", "Agree with the head referee on any extra jobs (like foot faults on the serve)."],
      during: ["Watch your lines on every ball, including the serve. Give your signal right away and hold it until the referee sees it.", "Call what you saw, not what the players say. If you couldn't see it, use the signal for that."] },
    { id: "board", h: "Scoreboard", lead: "You flip the score after every point and keep the set count.",
      before: ["Check which side of the board belongs to which team, and set it to 0–0."],
      during: ["Flip only after the referee signals who won the point. If you're not sure, check the scorekeeper.", "After each set, add to the set count and reset the points. Teams usually switch sides, so the board may need to switch too: ask the head ref."] },
  ],
  sigH: "Referee hand signals",
  sigLead: "Referees whistle, then show what happened and which team gets the point. These are the ones you'll see most.",
  sigs: [
    ["Point and next serve", "Arm out to the side toward the team that won the rally (and will serve)."],
    ["Ball in", "Arm and fingers pointing to the floor on the side where it landed."],
    ["Ball out", "Forearms raised up, hands open, palms facing the body."],
    ["Ball touched", "Brush the palm of one hand across the fingers of the other, held up."],
    ["Double contact", "Two fingers held up, spread apart."],
    ["Four hits", "Four fingers held up, spread apart."],
    ["Catch or lift", "Forearm lifted slowly, palm up."],
    ["Net touched", "Point to the net on the side of the player who touched it."],
    ["Reaching over the net", "Hand held over the net, palm down."],
    ["Over the center line", "Point to the center line."],
    ["Out of rotation or position", "Forefinger drawing a circle."],
    ["Attack fault (like a back-row attack)", "Downward motion of the forearm, hand open."],
    ["Block fault or screen", "Both arms up, palms forward."],
    ["Late serve (8 seconds)", "Eight fingers held up, spread apart."],
    ["Replay", "Both thumbs up."],
    ["Timeout", "One hand flat on top of the other's fingers (a T), then point to the team."],
    ["Substitution", "Forearms rolling around each other."],
    ["End of set or match", "Forearms crossed in front of the chest, hands open."],
  ],
  flagH: "Line judge flag signals",
  flagLead: "Hold the flag in the hand nearer the court. Signal right away, and hold it until the referee has seen it.",
  flags: [
    ["In", "Point the flag down at the floor."],
    ["Out", "Flag straight up."],
    ["Touched by the receiving team, then out", "Flag up, and touch the top of it with the palm of your free hand."],
    ["Antenna, outside the antenna, or foot fault on the serve", "Wave the flag over your head, then point to the antenna or the line."],
    ["Couldn't see it", "Both arms and hands crossed in front of your chest."],
  ],
  tipsH: "Doing it well",
  tips: ["Be at the court on time, in your team shirt, with your phone put away.", "No cheering or reactions while you're working, for either team.", "Make every call firmly and quickly. A clear call that's sometimes wrong beats a slow, unsure one.", "If a coach or parent argues, don't argue back: let the head referee handle it.", "Ask the head referee anything before the first serve. That's what they're there for."],
  note: "Events have their own rules (sets, subs, libero serving). The head referee has the final say.",
};

const ES: G = {
  title: "Trabajo de arbitraje: guía para jugadores",
  lead: "Entre partidos, tu equipo dirige otro partido en tu cancha. Aquí está qué hace cada tarea, qué mirar y las señales. El primer árbitro manda: si tienes dudas, pregúntale antes de empezar.",
  jobs: [
    { id: "r2", h: "Segundo árbitro", lead: "En el piso, junto al poste de la red, frente a la silla del primer árbitro. Miras la red y la línea central, y manejas los cambios y los tiempos.",
      before: ["Pide al anotador las dos hojas de alineación. Antes de cada saque, revisa que el equipo que recibe esté en su orden (la fila de adelante delante de su fila de atrás, izquierda y derecha como está escrito).", "Acuerda con el primer árbitro quién mira qué. Normalmente tú miras la red de tu lado, la línea central y la antena más cercana."],
      during: ["Muévete por la línea lateral siguiendo el balón para ver bajo y a lo largo de la red.", "Pita y señala las faltas que te tocan: jugador que toca la red, pie que cruza por completo la línea central, balón que toca tu antena o pasa por fuera.", "Pita y concede tiempos y cambios cuando un entrenador lo pida (solo con el balón muerto). Haz la señal, confirma con el anotador y deja seguir el juego.", "Después de cada jugada, mira al anotador: la hoja y el marcador deben coincidir antes del siguiente saque."],
      after: ["Revisa la hoja con el anotador al final de cada set.", "Recoge el balón y las hojas de alineación para el siguiente set."] },
    { id: "score", h: "Anotador", lead: "Llevas la hoja oficial. Resuelve las dudas, así que limpio y correcto vale más que rápido.",
      before: ["Escribe la alineación inicial de cada equipo en orden de saque, según las hojas, y anota qué equipo saca primero.", "Anota el líbero de cada equipo."],
      during: ["Marca cada punto para el equipo correcto y lleva quién saca: cuando un equipo recupera el saque, saca el siguiente de su orden.", "Anota cada cambio (número que entra, número que sale) y cuéntalos; avisa al segundo árbitro si un equipo ya no tiene cambios o si un cambio no es válido.", "Anota cada tiempo. La mayoría de los torneos permiten dos por equipo por set.", "Si saca quien no le toca, avisa de inmediato al segundo árbitro."],
      after: ["Al final del set, escribe el marcador final y la hora, y tacha las casillas sin usar.", "Puede que los entrenadores o capitanes firmen al final del partido; sigue la hoja del torneo."] },
    { id: "libero", h: "Control del líbero", lead: "Anotas cada vez que el líbero entra o sale. Los reemplazos del líbero no cuentan como cambios, así que es fácil equivocarse.",
      before: ["Pide las alineaciones al anotador y anota el número del líbero de cada equipo."],
      during: ["Cada vez que entra el líbero, anota qué jugador salió. Cuando el líbero sale, debe ser por ese mismo jugador.", "Debe haber una jugada completa entre la salida del líbero y su regreso.", "En la mayoría de los torneos de club el líbero puede sacar en un solo puesto de la rotación. Anótalo si lo hace y avisa si saca en otro.", "Si algo no es válido, avisa al segundo árbitro antes del siguiente saque."] },
    { id: "lines", h: "Jueces de línea", lead: "Te paras en una esquina con una bandera y marcas la línea más cercana: dentro, fuera, tocado.",
      before: ["Normalmente son dos, en esquinas opuestas, de 1 a 3 metros detrás de la esquina. Cada uno mira la línea de fondo y la lateral a su derecha.", "Acuerda con el primer árbitro si tienes otras tareas (como faltas de pie en el saque)."],
      during: ["Mira tus líneas en cada balón, también en el saque. Haz la señal enseguida y sostenla hasta que el árbitro la vea.", "Marca lo que viste, no lo que dicen los jugadores. Si no lo viste, usa la señal para eso."] },
    { id: "board", h: "Marcador", lead: "Cambias el marcador después de cada punto y llevas la cuenta de sets.",
      before: ["Revisa qué lado del marcador es de cada equipo y ponlo en 0–0."],
      during: ["Cambia el punto solo después de que el árbitro señale quién ganó. Si no estás seguro, pregunta al anotador.", "Después de cada set, suma el set y reinicia los puntos. Los equipos suelen cambiar de lado: pregunta al primer árbitro si el marcador también cambia."] },
  ],
  sigH: "Señales de los árbitros",
  sigLead: "Los árbitros pitan y luego muestran qué pasó y qué equipo gana el punto. Estas son las que más vas a ver.",
  sigs: [
    ["Punto y siguiente saque", "Brazo extendido hacia el equipo que ganó la jugada (y va a sacar)."],
    ["Balón dentro", "Brazo y dedos apuntando al piso del lado donde cayó."],
    ["Balón fuera", "Antebrazos arriba, manos abiertas, palmas hacia el cuerpo."],
    ["Balón tocado", "Rozar con la palma de una mano los dedos de la otra, en alto."],
    ["Doble golpe", "Dos dedos arriba, separados."],
    ["Cuatro golpes", "Cuatro dedos arriba, separados."],
    ["Retención", "Levantar despacio el antebrazo, palma arriba."],
    ["Toque de red", "Señalar la red del lado del jugador que la tocó."],
    ["Pasar la mano sobre la red", "Mano sobre la red, palma abajo."],
    ["Pasar la línea central", "Señalar la línea central."],
    ["Fuera de rotación o de posición", "Dibujar un círculo con el dedo índice."],
    ["Falta de ataque (como un zaguero que ataca)", "Mover el antebrazo hacia abajo, mano abierta."],
    ["Falta de bloqueo o pantalla", "Ambos brazos arriba, palmas al frente."],
    ["Saque tardío (8 segundos)", "Ocho dedos arriba, separados."],
    ["Repetir la jugada", "Ambos pulgares arriba."],
    ["Tiempo", "Una mano plana sobre los dedos de la otra (una T), y señalar al equipo."],
    ["Cambio", "Antebrazos girando uno alrededor del otro."],
    ["Fin del set o del partido", "Antebrazos cruzados frente al pecho, manos abiertas."],
  ],
  flagH: "Señales con bandera del juez de línea",
  flagLead: "Lleva la bandera en la mano más cercana a la cancha. Señala enseguida y sostén la señal hasta que el árbitro la vea.",
  flags: [
    ["Dentro", "Bandera apuntando al piso."],
    ["Fuera", "Bandera hacia arriba."],
    ["Tocado por el equipo que recibe, y fuera", "Bandera arriba, y tocar la punta con la palma de la otra mano."],
    ["Antena, por fuera de la antena o falta de pie en el saque", "Agitar la bandera sobre la cabeza y señalar la antena o la línea."],
    ["No lo pude ver", "Ambos brazos y manos cruzados frente al pecho."],
  ],
  tipsH: "Cómo hacerlo bien",
  tips: ["Llega a tiempo a la cancha, con la camiseta del equipo y el teléfono guardado.", "Mientras trabajas, no animes ni reacciones por ningún equipo.", "Marca con firmeza y rápido. Una señal clara vale más que una lenta y dudosa.", "Si un entrenador o un padre reclama, no discutas: deja que lo maneje el primer árbitro.", "Pregúntale lo que sea al primer árbitro antes del primer saque. Para eso está."],
  note: "Cada torneo tiene sus reglas (sets, cambios, saque del líbero). El primer árbitro tiene la última palabra.",
};

export const WORK_ANCHOR: Record<string, string> = { "Down ref": "r2", Scorekeeper: "score", "Libero tracker": "libero", "Line judges": "lines", Scoreboard: "board" };

export function WorkGuide({ back }: { back?: { href: string; label: string } }) {
  const g = getLang() === "es" ? ES : EN;
  const jump = (id: string) => (e: MouseEvent) => { e.preventDefault(); document.getElementById("work-" + id)?.scrollIntoView({ behavior: "smooth" }); };
  return <article className="lv-guide lv-work">
    {back && <a className="lv-back" href={back.href}>‹ {back.label}</a>}
    <h1>{g.title}</h1>
    <p className="lv-guide-lead">{g.lead}</p>
    <nav className="lv-guide-toc" aria-label={tr("In this guide")}>{g.jobs.map((j) => <a key={j.id} href={"#work-" + j.id} onClick={jump(j.id)}>{j.h}</a>)}<a href="#work-signals" onClick={jump("signals")}>{g.sigH}</a><a href="#work-flags" onClick={jump("flags")}>{g.flagH}</a></nav>
    {g.jobs.map((j) => <section key={j.id} id={"work-" + j.id} className="lv-card">
      <h2>{j.h}</h2><p>{j.lead}</p>
      <h3>{tr("Before the match")}</h3><ul>{j.before.map((x, i) => <li key={i}>{x}</li>)}</ul>
      <h3>{tr("During play")}</h3><ul>{j.during.map((x, i) => <li key={i}>{x}</li>)}</ul>
      {j.after && <><h3>{tr("After each set")}</h3><ul>{j.after.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
    </section>)}
    <section id="work-signals" className="lv-card"><h2>{g.sigH}</h2><p>{g.sigLead}</p><dl className="lv-guide-dl">{g.sigs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
    <section id="work-flags" className="lv-card"><h2>{g.flagH}</h2><p>{g.flagLead}</p><dl className="lv-guide-dl">{g.flags.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
    <section className="lv-card"><h2>{g.tipsH}</h2><ul>{g.tips.map((x, i) => <li key={i}>{x}</li>)}</ul></section>
    <p className="lv-note">{g.note}</p>
  </article>;
}
