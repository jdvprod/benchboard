/** English / Spanish for the public sites (FloorCall Live). The coaching app stays English: it never calls setLang.
 * tr("Set {n}", { n: 2 }) looks the English text up and fills in the blanks. */
import { ACTIONS } from "../sports/volleyball/actions";

export type Lang = "en" | "es";
let lang: Lang = "en";
export const getLang = () => lang;
export const locale = () => (lang === "es" ? "es-US" : undefined);
const KEY = "bbl-lang";
export function initLang(): Lang {
  let saved: string | null = null; try { saved = localStorage.getItem(KEY); } catch { /* private window */ }
  lang = saved === "es" || saved === "en" ? saved : /^es\b/i.test(navigator.language || "") ? "es" : "en";
  document.documentElement.lang = lang;
  return lang;
}
export function setLang(l: Lang) { lang = l; try { localStorage.setItem(KEY, l); } catch { /* private window */ } document.documentElement.lang = l; }

export const ES: Record<string, string> = {
  "Before you go live": "Antes de transmitir", "Battery {n}%: a match can take most of it. Plug in if you can.": "Batería {n}%: un partido puede gastar casi toda. Conéctalo si puedes.", "Battery {n}%{c}": "Batería {n}%{c}", "charging": "cargando", "Slow connection: the video will be choppy. Wi-Fi or a stronger signal helps.": "Conexión lenta: el video se cortará. Ayuda el Wi-Fi o mejor señal.", "Connection looks good": "La conexión se ve bien", "Turn on Do Not Disturb so a call doesn't stop the stream": "Activa No molestar para que una llamada no corte la transmisión", "Hold the phone sideways, high and behind the end line if you can": "Sostén el teléfono de lado, alto y detrás de la línea de fondo si puedes",
  "FloorCall Live home": "Inicio de FloorCall Live",
  "Set {n} · to {t}": "Set {n} · a {t}", "Match point {team}": "Punto de partido {team}", "Set point {team}": "Punto de set {team}", "Switch sides": "Cambiar de lado", "Point {team}, now {n}": "Punto {team}, ahora {n}", "{n} sets won": "{n} sets ganados", "Take a point off {team}": "Quitar un punto a {team}", "Timeout": "Tiempo", "Set over": "Set terminado", "{team} win set {n}, {score}": "{team} gana el set {n}, {score}", "Finish the match": "Terminar el partido", "Start set {n} (switch sides)": "Empezar el set {n} (cambiar de lado)", "Undo the last point": "Deshacer el último punto", "Share the result": "Compartir el resultado", "Want kills, aces and passing for every player? Coaches track it free in FloorCall.": "¿Quieres remates, aces y recepción de cada jugador? Los entrenadores lo registran gratis en FloorCall.", "Keep score for any game: practice, pickup or a match. Big numbers for the gym, sets and serve handled for you. Nothing to sign up for.": "Lleva el marcador de cualquier juego: práctica, amistoso o partido. Números grandes para el gimnasio; los sets y el saque se llevan solos. Sin registrarte.", "Left side": "Lado izquierdo", "Right side": "Lado derecho", "Format": "Formato", "Best of 3": "Al mejor de 3", "Best of 5": "Al mejor de 5", "One set": "Un set", "Sets to": "Sets a", "To {n}": "A {n}", "Win by two. The deciding set goes to 15.": "Se gana por dos. El set decisivo es a 15.", "Win by two.": "Se gana por dos.", "Start": "Empezar", "Start a new match": "Empezar un partido nuevo", "Back to the game ({score})": "Volver al juego ({score})", "Just need a scoreboard? Keep score for any game": "¿Solo necesitas un marcador? Lleva el marcador de cualquier juego",
  "Which number are you?": "¿Qué número eres?", "Your number": "Tu número", "Rotation {n}: your position starts in {list}. Pick your number above to see just you.": "Rotación {n}: tu posición empieza en {list}. Elige tu número arriba para verte solo a ti.", "in": "en",
  "Your position": "Tu posición", "Clear": "Quitar", "Setter": "Armador(a)", "Outside": "Punta", "Middle": "Central", "Opposite": "Opuesto(a)", "Libero": "Líbero", "Defensive specialist": "Especialista defensivo", "You're highlighted on every play and rotation.": "Estás resaltado en cada jugada y rotación.", "Pick yours and it's highlighted on every play and rotation.": "Elige la tuya y se resalta en cada jugada y rotación.", "Where to stand": "Dónde pararte", "Boards": "Pizarras", "Drawing boards": "Pizarras", "Ask the coaches": "Pide a los entrenadores", "Want more work on something? Tap it and the coaches see it. They can't reply here; they'll cover it at practice.": "¿Quieres trabajar más en algo? Tócalo y los entrenadores lo verán. No pueden responder aquí; lo verán en la práctica.", "A drill for {skill}": "Un ejercicio de {skill}", "Setting": "Armado", "Blocking": "Bloqueo", "Defense": "Defensa", "Asked": "Pedido", "Couldn't send that. Check your connection.": "No se pudo enviar. Revisa tu conexión.", "You: {spots}. Watch the highlighted player.": "Tú: {spots}. Sigue al jugador resaltado.", "Your position isn't in this play.": "Tu posición no está en esta jugada.", "Walk us through it": "Explícanos esta jugada", "Run it in practice": "Practicarla en el entrenamiento", "Phase": "Fase", "Rotation": "Rotación", "R{n}": "R{n}", "Serve receive": "Recepción de saque", "Base defense": "Defensa base", "NET": "RED", "You": "Tú", "back right": "atrás a la derecha", "front right": "adelante a la derecha", "front middle": "adelante al centro", "front left": "adelante a la izquierda", "back left": "atrás a la izquierda", "back middle": "atrás al centro", "Rotation {n}: you start in position {p} ({where}).": "Rotación {n}: empiezas en la posición {p} ({where}).", "The dashed arrow is where you go after the serve.": "La flecha punteada es adonde vas después del saque.", "Your position isn't on the court in this rotation.": "Tu posición no está en la cancha en esta rotación.", "You serve in rotation {list}.": "Sacas en la rotación {list}.", "Pick your position above to see where you stand.": "Elige tu posición arriba para ver dónde te paras.", "Go over this rotation": "Repasar esta rotación", "Attack": "Ataque", "Serve": "Saque", "OPPONENT": "RIVAL", "{board} board": "Pizarra de {board}", "This board is empty right now.": "Esta pizarra está vacía por ahora.", "Go over this board": "Repasar esta pizarra", "Live video": "Video en vivo", "You're live": "Estás en vivo", "filmed by {name}": "grabado por {name}", "Stop streaming": "Dejar de transmitir", "Followers of the team are watching. Nothing is recorded.": "Los seguidores del equipo están viendo. No se graba nada.", "{name} is streaming this match. Sign in to watch.": "{name} está transmitiendo este partido. Inicia sesión para verlo.", "A parent": "Un padre o madre", "This team's stream minutes are used up for the month.": "Este equipo ya usó sus minutos de transmisión del mes.", "This stream isn't available to this account.": "Esta transmisión no está disponible para esta cuenta.", "Starting\u2026": "Iniciando…", "Go live from this phone": "Transmitir en vivo desde este teléfono", "Film the match for families following the team. Nothing is recorded.": "Graba el partido para las familias que siguen al equipo. No se graba nada.", "You asked to stream. The coaches will approve you.": "Pediste transmitir. Los entrenadores te aprobarán.", "Ask the coaches to let me stream": "Pedir a los entrenadores permiso para transmitir", "Parents can stream right away; other family members need the coaches' OK.": "Los padres pueden transmitir de inmediato; otros familiares necesitan el permiso de los entrenadores.", "The stream was stopped.": "Se detuvo la transmisión.", "Couldn't start the stream.": "No se pudo iniciar la transmisión.",
  // tournament game day, work crews, the family guide
  "Arrive by": "Llegar a las", "Jersey": "Uniforme", "Address": "Dirección", "Meet at": "Punto de encuentro", "Bring": "Llevar", "Also": "Además",
  "Down ref": "Segundo árbitro", "Scorekeeper": "Anotador", "Libero tracker": "Control del líbero", "Line judges": "Jueces de línea", "Scoreboard": "Marcador",
  "First club tournament? Read the family guide": "¿Primer torneo de club? Lean la guía para familias", "Family guide": "Guía para familias", "New to club volleyball?": "¿Nuevos en el voleibol de club?",
  "Read the family guide, and {team}'s {h}-hour rule for talking with coaches.": "Lean la guía para familias y la regla de {h} horas de {team} para hablar con los entrenadores.",
  "Read the family guide: how a tournament day works, work duty, and what to bring.": "Lean la guía para familias: cómo es un día de torneo, el arbitraje y qué llevar.",
  "In this guide": "En esta guía", "Working a match? Learn each job": "¿Les toca arbitrar? Aprendan cada tarea", "New to club volleyball? Read the family guide": "¿Nuevos en el voleibol de club? Lean la guía para familias", "Private lessons or a clinic? See your lessons": "¿Clases privadas o una clínica? Vean sus clases", "Every event has its own rules. When in doubt, ask your coach or the tournament desk.": "Cada torneo tiene sus propias reglas. Si tienen dudas, pregunten al entrenador o en la mesa del torneo.",
  "FloorCall Live": "FloorCall Live",
  // stats helper (a parent tracking from the coach's link)
  "Stats helper": "Ayudante de estadísticas", "This helper link isn't active. Ask the coach for a new one.": "Este enlace de ayudante no está activo. Pidan uno nuevo al entrenador.",
  "This helper link has expired. Ask the coach for a new one.": "Este enlace de ayudante venció. Pidan uno nuevo al entrenador.",  "Too many tries. Wait a few minutes.": "Demasiados intentos. Esperen unos minutos.", "The coach deleted this match.": "El entrenador borró este partido.", "Us": "Nosotros", "Them": "Ellos", "sets": "sets",
  "No signal. Your plays are kept on this phone and will send when you're back online.": "Sin señal. Sus jugadas quedan en este teléfono y se enviarán cuando vuelva la conexión.",
  "Saving…": "Guardando…", "All plays saved.": "Todas las jugadas guardadas.", "You're tracking for": "Están anotando para", "This match is closed.": "Este partido está cerrado.",
  "Waiting for the coach to start the next match.": "Esperando a que el entrenador empiece el próximo partido.", "Match over": "Partido terminado",
  "Thanks for tracking! The coach has every play. You can close this page.": "¡Gracias por anotar! El entrenador tiene todas las jugadas. Pueden cerrar esta página.",
  "Thanks! Keep this page open: when the coach starts the next match, it shows up here by itself.": "¡Gracias! Dejen esta página abierta: cuando el entrenador empiece el próximo partido, aparecerá aquí sola.",
  "over": "terminado", "Who serves first in set": "¿Quién saca primero en el set", "Who serves first?": "¿Quién saca primero?",
  "Tap a player, then what they did. The coach keeps the score.": "Toquen una jugadora o jugador y luego lo que hizo. El entrenador lleva el marcador.",
  "Tap a player, then what they did. Points without a player go below.": "Toquen una jugadora o jugador y luego lo que hizo. Los puntos sin jugador van abajo.",
  "Players": "Jugadores", "What they did": "Qué hizo", "Pick a player first.": "Primero elijan un jugador.", "No player:": "Sin jugador:",
  "Kill": "Remate", "Hit error": "Error de ataque", "Hit (in play)": "Ataque (en juego)", "Serve error": "Error de saque", "Block": "Bloqueo", "Block assist": "Bloqueo compartido", "Dig": "Defensa", "Assist": "Asistencia", "Ace": "Ace",
  "Their error": "Error de ellos", "Their kill": "Remate de ellos", "Their ace": "Ace de ellos", "Our point (other)": "Punto nuestro (otro)", "Their point (other)": "Punto de ellos (otro)",
  "Point": "Punto", "Point us": "Punto nuestro", "Point them": "Punto de ellos", "New set": "Nuevo set", "we serve": "sacamos", "they serve": "sacan ellos", "Undo": "Deshacer", "Your last plays": "Sus últimas jugadas",
  "Only one phone should keep score. If the coach is also tapping points, tell them you've got it.": "Solo un teléfono debe llevar el marcador. Si el entrenador también marca puntos, avísenle que ustedes lo llevan.",

  // scoreboard
  "Live · ": "En vivo · ", "Set {n}": "Set {n}", "Final": "Final", "Not started": "Sin empezar", "Starting soon": "Empieza pronto", "End of set {n}": "Fin del set {n}",
  "Sets {a}–{b}": "Sets {a}–{b}", "Sets": "Sets", "Pts": "Pts", "Serving": "Al saque", "{n}-0 run · {team}": "Racha de {n}-0 · {team}", "Score": "Marcador",
  "Sets won": "Sets ganados", "Points this set": "Puntos en este set", "serving": "al saque",
  // site
  "Follow the game, point by point.": "Sigue el partido, punto por punto.", "Live scores, box scores and player stats, straight from the bench. Enter the code your coach shared, or open their link.": "Marcador en vivo y estadísticas de cada jugador, directo desde la banca. Escribe el código que compartió el entrenador o abre su enlace.",
  "Team or game code": "Código del equipo o del partido", "Follow": "Seguir", "Finding…": "Buscando…", "Codes are 6 letters and numbers, like K7Q2XM.": "Los códigos tienen 6 letras y números, como K7Q2XM.",
  "No team or game uses that code. Check it with the coach.": "Ningún equipo o partido usa ese código. Confírmalo con el entrenador.", "Couldn't check the code. Check your connection.": "No se pudo revisar el código. Revisa tu conexión.",
  "This site isn't connected yet.": "Este sitio aún no está conectado.", "Back to {team}": "Volver a {team}", "Loading…": "Cargando…", "Loading the game…": "Cargando el partido…",
  "Stats recorded by the team's coaches with FloorCall": "Estadísticas registradas por los entrenadores del equipo con FloorCall", "Privacy": "Privacidad", "Terms": "Términos", "Help": "Ayuda",
  "Updated just now": "Actualizado hace un momento", "Updated {n}s ago": "Actualizado hace {n} s", "Reconnecting…": "Reconectando…", "Too many codes that didn't match. Wait a few minutes, then check the code with the coach.": "Demasiados códigos que no coinciden. Espera unos minutos y confirma el código con el entrenador.",
  "We couldn't find that team. Check the link or code with the coach.": "No encontramos ese equipo. Confirma el enlace o el código con el entrenador.",
  "This game link isn't active. Ask the coach for a new one.": "Este enlace ya no está activo. Pide uno nuevo al entrenador.", "Live links aren't set up for this site yet.": "Los enlaces en vivo aún no están listos en este sitio.",
  // team hub
  "Home": "Inicio", "Schedule": "Calendario", "Stats": "Estadísticas", "Roster": "Plantel", "Record": "Récord", "Season": "Temporada", "Team sections": "Secciones del equipo",
  "Live now · {where}{opp}": "En vivo · {where}{opp}", "vs ": "vs ", "at ": "en ", "Open the gamecast": "Ver el partido en vivo", "TV scoreboard": "Marcador para TV", "A sample match playing itself, just as families see a real one. Made-up teams and players.": "Un partido de ejemplo que se juega solo, como las familias ven uno real. Equipos y jugadores inventados.", "Bench": "Banca", "Both": "Ambos", "Demo controls": "Controles de la demostración", "Demo game": "Partido de demostración", "Did not play": "No jugó", "Error": "Error", "Errors": "Errores", "From what the home staff marked: their kills, aces and errors, and points with no play named (OTH).": "Según lo que marcó el cuerpo técnico local: sus remates, aces y errores, y los puntos sin jugada marcada (OTR).", "Game leaders": "Líderes del partido", "Get FloorCall for your team": "Consigue FloorCall para tu equipo", "In play": "En juego", "Jump to set": "Ir al set", "LAST MARKED PLAY": "ÚLTIMA JUGADA MARCADA", "Landed in area {z}": "Cayó en la zona {z}", "Leaders show once players have kills, aces, digs, blocks or assists.": "Los líderes aparecen cuando haya remates, aces, defensas, bloqueos o asistencias.", "Live demo · {s}×": "Demostración en vivo · {s}×", "Live": "En vivo", "No code? Watch a demo game": "¿Sin código? Mira un partido de demostración", "No number marked": "Sin número marcado", "No stats": "Sin estadísticas", "Not tracked": "Sin registrar", "Other points": "Otros puntos", "Pause": "Pausa", "Paused": "En pausa", "Plays show here when the coach marks where the ball landed.": "Las jugadas aparecen aquí cuando el entrenador marca dónde cayó el balón.", "Point · ace": "Punto · ace", "Point · kill": "Punto · remate", "Replay": "Repetición", "Service aces": "Aces de saque", "Set {n} chart": "Gráfica del set {n}", "Set": "Set", "Show": "Mostrar", "Speed": "Velocidad", "Starters": "Titulares", "This set": "Este set", "Win chance": "Probabilidad de ganar", "area {z}": "zona {z}", "out": "fuera", "{n} as a team": "{n} como equipo", "{them}: {k} kills, {a} aces, {e} errors. SP = sets played. PCT = (kills − errors) ÷ attempts.": "{them}: {k} remates, {a} aces, {e} errores. SJ = sets jugados. PCT = (remates − errores) ÷ intentos.", "Schedule changes": "Cambios de horario", "If we win: {x}": "Si ganamos: {x}", "If we lose: {x}": "Si perdemos: {x}", "Before the match": "Antes del partido", "During play": "Durante el juego", "After each set": "Después de cada set", "Score after every set": "Marcador tras cada set", "One notification on your lock screen that updates after every set": "Una sola notificación en la pantalla de bloqueo que se actualiza tras cada set", ", plus the score after every set": ", y el marcador tras cada set", "set scores": "el marcador de cada set", "Next": "Próximo", "vs {opp}": "vs {opp}", "Big-type scoreboard for a TV or laptop at the gym": "Marcador grande para una TV o laptop en el gimnasio", "TV scoreboard for the gym ›": "Marcador para la TV del gimnasio ›", "No match live right now. This screen updates on its own when one starts.": "No hay partido en vivo ahora. Esta pantalla se actualiza sola cuando empiece uno.", "Season leaders": "Líderes de la temporada", "All stats ›": "Todas las estadísticas ›",
  "Coming up": "Próximos partidos", "Full schedule ›": "Calendario completo ›", "Results": "Resultados", "All results ›": "Todos los resultados ›", "Stats only": "Solo estadísticas",
  "No results yet. Scores show up here as soon as the first point is recorded.": "Aún no hay resultados. Los marcadores aparecen aquí desde el primer punto.",
  "Season stats": "Estadísticas de la temporada", "Season stats show up after the first match.": "Las estadísticas aparecen después del primer partido.", "{n} matches · {s} sets": "{n} partidos · {s} sets", "1 match · {s} sets": "1 partido · {s} sets",
  "Player": "Jugador", "SP sets played · K/S kills per set · Hit% (kills − errors) ÷ attempts · Pass on a 0–3 scale · D/S digs per set.": "SP sets jugados · K/S remates por set · Hit% (remates − errores) ÷ intentos · Recepción en escala de 0 a 3 · D/S defensas por set.",
  "‹ Roster": "‹ Plantel", "Player #{n}": "Jugador #{n}", "This season": "Esta temporada", "Game log": "Partido por partido", "No stats yet this season.": "Aún no hay estadísticas esta temporada.",
  "Date": "Fecha", "Opponent": "Rival", "Kills": "Remates", "Hitting": "Ataque", "Aces": "Aces", "Passing": "Recepción", "Digs": "Defensas", "Blocks": "Bloqueos", "Assists": "Asistencias", "Sets played": "Sets jugados",
  "{v} per set": "{v} por set", "{n} swings": "{n} ataques", "{v} serves in": "{v} saques adentro", "{n} passes": "{n} recepciones",
  // game
  "Gamecast": "En vivo", "Box score": "Estadísticas", "Play-by-play": "Jugadas", "Team stats": "Equipo", "Game sections": "Secciones del partido", " · Away": " · Visitante", " · Home": " · Local",
  "Follow a player": "Seguir a un jugador", "Choose…": "Elegir…", " · on the court now": " · en la cancha ahora", "Hitting {h} on {n} swings": "Ataque {h} en {n} intentos", " · passing {p} on {n}": " · recepción {p} en {n}",
  "Pick a player to see their numbers update with every point.": "Elige a un jugador para ver sus números con cada punto.", "Latest points": "Últimos puntos", "Announcements": "Avisos", "News": "Avisos", "All ›": "Todos ›", "New": "Nuevo", "Pinned": "Fijado", "No announcements from the coaches yet.": "Aún no hay avisos de los entrenadores.", "Read team announcements": "Leer los avisos del equipo", "Messages from {team}'s coaches are for followers. Sign in or create a free account to read them.": "Los mensajes de los entrenadores de {team} son para seguidores. Inicia sesión o crea una cuenta gratis para leerlos.", "Last play": "Última jugada", "Final play": "Jugada final", "Court: {team} on the left, {them} on the right": "Cancha: {team} a la izquierda, {them} a la derecha", "{team} point": "Punto de {team}", "Full play-by-play": "Jugada a jugada completa", "In progress": "En curso", "End of set": "Fin del set", "Start of set {n}": "Inicio del set {n}", " · area {z}": " · zona {z}", "Play": "Jugada", "Momentum · set {n}": "Impulso · set {n}", "{team} ahead": "{team} adelante", "Leaders": "Líderes",
  "Team": "Equipo", "{them}: {k} kills, {a} aces, {e} errors. SP = sets played. Hit% = (kills − errors) ÷ attempts.": "{them}: {k} remates, {a} aces, {e} errores. SP = sets jugados. Hit% = (remates − errores) ÷ intentos.",
  "Every touch": "Cada toque", "Only {name}": "Solo {name}", " · in progress": " · en juego", "Points": "Puntos", "Errors (points given)": "Errores (puntos regalados)", "Side-out %": "% de side-out", "Serve in %": "% de saques adentro", "Hitting %": "% de ataque", "Pass average": "Promedio de recepción",
  "Opponent numbers come from what {team}'s staff recorded; some only exist for {team}.": "Los números del rival vienen de lo que registró el cuerpo técnico de {team}; algunos solo existen para {team}.",
  "Set {n} · {team} serves first": "Set {n} · {team} saca primero", "Timeout {team}": "Tiempo fuera {team}", "Sub: {a} in for {b}": "Cambio: entra {a} por {b}", "player": "jugador", " (their #{n})": " (su #{n})",
  "W": "G", "L": "P",
  "On the court": "En la cancha", "Rotation {n}": "Rotación {n}", "{team} serving": "{team} al saque", "Net": "Red",
  "Season in review": "La temporada", "{n} matches": "{n} partidos", "Longest win streak": "Mejor racha", "Won {n} straight": "{n} victorias seguidas", "Lost {n} straight": "{n} derrotas seguidas", "Biggest win": "Mejor victoria", "Best in a match": "Mejor marca en un partido",
  "Put the schedule in your calendar": "Pon el calendario del equipo en tu teléfono",
  "Subscribe once. Games, tournament matches and practices show up in your phone's calendar and update by themselves when a time or court changes.": "Suscríbete una vez. Los partidos, los partidos de torneo y los entrenamientos aparecen en el calendario de tu teléfono y se actualizan solos cuando cambia una hora o una cancha.",
  "Subscribe (iPhone, iPad, Mac, Outlook)": "Suscribirse (iPhone, iPad, Mac, Outlook)",
  "Add to Google Calendar": "Agregar a Google Calendar",
  "Copied": "Copiado", "TBD": "Por definir",
  "Copy the calendar link": "Copiar el enlace del calendario",
  "Download once instead": "Mejor descargarlo una vez",
  "Your teams": "Tus equipos", "Add to calendar": "Agregar al calendario", "Remove {team}": "Quitar {team}",
  // tournament
  "Working: {x}": "Arbitrando: {x}", "Court {n}": "Cancha {n}", "Ref duty": "Arbitraje", "Upcoming": "Próximo", "Bracket": "Llave", "Pool": "Grupo", "{pool} standings": "Tabla del {pool}", "Live now": "En vivo ahora",
  // notifications
  "Get notified": "Recibir avisos", "Your player (optional)": "Tu jugador (opcional)", "No one in particular": "Nadie en particular", "Their kills, digs and more come with every final.": "Sus remates, defensas y más llegan con cada resultado final.", "Finals start with {name}'s numbers.": "Los resultados finales empiezan con los números de {name}.", "Notifications on": "Avisos activados", "Change": "Cambiar", "Match starts": "Inicio del partido", "Final scores": "Resultado final", "Turn on notifications": "Activar avisos", "Turning on…": "Activando…", "Save": "Guardar", "Turn off": "Desactivar", "Cancel": "Cancelar",
  "Get a notification on this {device} when {team} starts a match and when it ends.": "Recibe un aviso en este {device} cuando {team} empiece un partido y cuando termine.",
  "Enter your email address.": "Escribe tu correo electrónico.",
  "Couldn't send the link.": "No se pudo enviar el enlace.",
  "Enter your name.": "Escribe tu nombre.",
  "Use a password with at least 8 characters.": "Usa una contraseña de al menos 8 caracteres.",
  "Enter your password.": "Escribe tu contraseña.",
  "Confirm you're 13 or older and agree to the Terms and Privacy Policy.": "Confirma que tienes 13 años o más y aceptas los Términos y la Política de Privacidad.",
  "Couldn't sign in. Try again.": "No se pudo iniciar sesión. Inténtalo de nuevo.",
  "Check your email": "Revisa tu correo",
  "Sign in": "Iniciar sesión",
  "Create free account": "Crear cuenta gratis",
  "Your name": "Tu nombre",
  "I'm": "Soy",
  "An athlete": "Atleta",
  "A parent or family member": "Padre, madre o familiar",
  "A fan": "Aficionado",
  "A coach": "Entrenador",
  "Email": "Correo electrónico",
  "Password": "Contraseña",
  "At least 8 characters": "Al menos 8 caracteres",
  "Send FloorCall news and new features to my inbox.": "Envíame noticias y novedades de FloorCall por correo.",
  "One moment…": "Un momento…",
  "Send reset link": "Enviar enlace",
  "Forgot password?": "¿Olvidaste tu contraseña?",
  "Back to sign in": "Volver a iniciar sesión",
  "This device hasn't signed in to your account before, so we sent a code to": "Este dispositivo no ha iniciado sesión en tu cuenta antes, así que enviamos un código a",
  "Enter it here, or open the link in that email on this device.": "Escríbelo aquí o abre el enlace de ese correo en este dispositivo.",
  "Code": "Código",
  "Couldn't send the email.": "No se pudo enviar el correo.",
  "Enter the code from the email.": "Escribe el código del correo.",
  "Verify and sign in": "Verificar e iniciar sesión",
  "Send a new code": "Enviar un código nuevo",
  "New code sent.": "Código nuevo enviado.",
  "Signed in as": "Sesión iniciada como",
  "Sign out": "Cerrar sesión",
  "Account": "Cuenta",
  "I'm 13 or older and agree to the": "Tengo 13 años o más y acepto los",
  "and": "y",
  "Privacy Policy": "Política de Privacidad",
  "If I'm under 18, a parent or guardian agrees too.": "Si tengo menos de 18 años, mi padre, madre o tutor también acepta.",
  "We sent a link to": "Enviamos un enlace a",
  "Open it to finish creating your account, then come back here and sign in.": "Ábrelo para terminar de crear tu cuenta y luego vuelve aquí e inicia sesión.",
  "If this email has an account, a reset link is on its way:": "Si este correo tiene una cuenta, el enlace para restablecer va en camino:",
  "Sign in to see your teams on this phone": "Inicia sesión para ver tus equipos en este teléfono",
  "Your teams follow your account to every phone.": "Tus equipos siguen a tu cuenta en cada teléfono.",
  "FloorCall sites": "Sitios de FloorCall",
  "Coaches": "Entrenadores",
  "Recruit": "Reclutamiento",
  "Team film": "Video del equipo",
  "Your coach shared film with the team. Sign in or create a free account to watch.": "Tu entrenador compartió video con el equipo. Inicia sesión o crea una cuenta gratis para verlo.",
  "Watch the film": "Ver el video",
  "Couldn't open the film. Check your connection.": "No se pudo abrir el video. Revisa tu conexión.",
  "This film isn't shared anymore. Ask your coach for a new link.": "Este video ya no está compartido. Pide un enlace nuevo a tu entrenador.",
  "{n} of {all} watched": "{n} de {all} vistos",
  "Previous": "Anterior",
  "Next clip": "Siguiente clip",
  "Going": "Voy", "Maybe": "Tal vez", "Can't go": "No puedo", "Can you make it?": "¿Puedes ir?", "Tell the coaches if you can make it": "Avisa a los entrenadores si puedes ir", "Sign in to tell {team}'s coaches if you can make it": "Inicia sesión para avisar a los entrenadores de {team} si puedes ir", "the team": "el equipo",
  "Playbook": "Jugadas", "Plays": "Jugadas", "play": "jugada", "plays": "jugadas", "Run it": "Ver movimiento", "See the team's plays": "Ver las jugadas del equipo", "The coaches haven't shared any plays yet.": "Los entrenadores aún no han compartido jugadas.", "{team}'s coaches share plays here for players and families. Sign in or create a free account to see them.": "Los entrenadores de {team} comparten jugadas aquí para jugadoras y familias. Inicia sesión o crea una cuenta gratis para verlas.",
  "Volunteer": "Voluntariado", "Volunteers needed": "Se necesitan voluntarios", "You're on it": "Te toca", "Covered": "Cubierto", "Sign up": "Apuntarme", "Sign up for {job}": "Apuntarme a {job}", "Drop out of {job}": "Salir de {job}", "Couldn't save. Check your connection.": "No se pudo guardar. Revisa tu conexión.",
  "Practice plan": "Plan del entrenamiento", "Save picture": "Guardar imagen", "Practice": "Entrenamiento", "practice": "entrenamiento", "Answering for": "Respondo por", "Just me": "Solo yo",
  "Great rep": "Gran jugada", "Solid": "Bien", "Needs work": "A mejorar", "For": "Para", "Show clips for": "Ver clips de", "Everyone": "Todos",
  "Create a free FloorCall account to get {team}'s match starts and final scores on this {device}.": "Crea una cuenta gratis de FloorCall para recibir los inicios de partido y los resultados finales de {team} en este {device}.",
  "You'll get {team}'s {what} on this {device}.": "Recibirás avisos de {team} ({what}) en este {device}.", "phone": "teléfono", "device": "dispositivo",
  "match starts and final scores": "inicio y resultado final", "match starts": "inicio de partidos", "final scores": "resultados finales",
  "Pick at least one: match starts or final scores.": "Elige al menos uno: inicio del partido o resultado final.",
  "Notifications are blocked for this site. Allow them in your browser's site settings, then try again.": "Los avisos están bloqueados para este sitio. Permítelos en la configuración del navegador y vuelve a intentarlo.",
  "Notifications weren't allowed.": "No se permitieron los avisos.", "Notifications aren't available for this team yet.": "Los avisos aún no están disponibles para este equipo.", "Couldn't connect. Check your connection and try again.": "No se pudo conectar. Revisa tu conexión y vuelve a intentarlo.",
  "On iPhone and iPad, notifications work once this page is on your Home Screen: tap Share, then Add to Home Screen, open {team} from there and turn them on.": "En iPhone y iPad los avisos funcionan cuando esta página está en tu pantalla de inicio: toca Compartir, luego Agregar a inicio, abre {team} desde ahí y actívalos.",
};
// plays, by the action's English name
const PLAYS_ES: Record<string, string> = {
  "Ace": "Ace", "Attack attempt": "Intento de ataque", "Attack blocked": "Ataque bloqueado", "Attack error": "Error de ataque", "Bad ref call": "Mala decisión arbitral", "Block / net error": "Error de bloqueo o red", "Block assist": "Bloqueo compartido", "Block touch": "Toque de bloqueo",
  "Communication error": "Error de comunicación", "Dig error": "Error de defensa", "Dig": "Defensa", "Block cover": "Cobertura de bloqueo", "Effort error": "Error de esfuerzo", "Free ball given": "Pelota regalada", "Free ball received": "Pelota fácil recibida", "Kill off the block (tool)": "Remate contra el bloqueo",
  "Kill": "Remate",  "Overpass": "Pelota pasada", "Pass 0 (reception error)": "Recepción 0 (error)", "Pass 1": "Recepción 1", "Pass 2": "Recepción 2", "Pass 3": "Recepción 3",
  "Point": "Punto", "Positioning error": "Error de posición", "Serve error (net)": "Error de saque (red)", "Serve error (out)": "Error de saque (afuera)", "Serve error": "Error de saque", "Serve in": "Saque adentro", "Set assist": "Asistencia", "Set attempt": "Intento de colocación", "Setting error": "Error de colocación", "Solo block": "Bloqueo",
};

export function tr(en: string, vars?: Record<string, string | number>): string {
  let s = lang === "es" ? ES[en] ?? en : en;
  if (vars) for (const k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
  return s;
}
/** A play's name ("Kill", "Opponent ace") in the page's language. */
export const playName = (code: string) => { const en = (ACTIONS as any)[code]?.long || code; return lang === "es" ? PLAYS_ES[en] ?? en : en; };
/** Opponent plays read naturally in each language: "Buchanan ace" / "Ace de Buchanan". */
export const oppPlay = (code: string, them: string) => lang === "es"
  ? ({ OE: `Error de ${them}`, OK: `Remate de ${them}`, OA: `Ace de ${them}`, TP: `Punto de ${them}` } as Record<string, string>)[code] || null
  : ({ OE: `${them} error`, OK: `${them} kill`, OA: `${them} ace`, TP: `${them} point` } as Record<string, string>)[code] || null;
