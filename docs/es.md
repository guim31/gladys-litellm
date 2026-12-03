# LiteLLM

Supervise desde Gladys su LiteLLM Proxy autoalojado, la pasarela que da una
única dirección compatible con OpenAI a muchos proveedores de LLM: si está en
línea, cuánto ha costado hoy y este mes, cuánto les queda a sus claves y
equipos de su presupuesto, y qué modelos han dejado de responder.

Esta integración solo **supervisa** la pasarela. Gladys conserva sus propios
proveedores de IA (OpenAI, Mistral, Ollama…): nada aquí hace pasar sus
conversaciones por LiteLLM.

Probada con un LiteLLM Proxy 1.112.1 real (base PostgreSQL, un modelo
simulado y un modelo apuntando a un puerto cerrado): gastos, presupuestos
superados, un modelo que falla, una clave errónea, una clave sin derechos de
administración, un proxy sin base de datos, un proxy en pausa y un puerto
cerrado. Comentarios e informes de errores son bienvenidos en
[GitHub](https://github.com/guim31/gladys-litellm/issues).

## Lo que obtiene

- **Un dispositivo pasarela**: en línea, versión de LiteLLM, gasto de hoy, del
  mes y de los últimos 30 días, número de modelos, modelos operativos y con
  fallos.
- **Un dispositivo por clave o equipo seguido**: su gasto y, si lo tiene, su
  presupuesto máximo, el presupuesto restante y la parte consumida (en
  porcentaje).
- Dos **disparadores de escena**: «Modelo de LiteLLM con fallos» y «Umbral de
  presupuesto de LiteLLM alcanzado».
- Una **acción de escena**, «Leer los gastos de LiteLLM», para un mensaje
  semanal o una condición.
- Un **widget del panel**, «LiteLLM», con la pasarela, los gastos, los modelos
  con fallos y los presupuestos.

Los importes están en dólares estadounidenses: LiteLLM cuenta todos los gastos
en dólares.

## Requisitos

- LiteLLM Proxy accesible desde Gladys por la red: no `localhost`, la
  integración se ejecuta en su propio contenedor.
- Una **base de datos** para el proxy (`DATABASE_URL`, PostgreSQL): LiteLLM
  guarda allí los gastos, las claves y los equipos. Sin ella, solo se muestran
  el estado en línea, la versión y los modelos.
- Una **clave de administración**. Lo mejor: cree un usuario con el rol
  `proxy_admin_viewer` (solo lectura) en la interfaz de administración
  (Internal users → Add user), y después una clave para ese usuario. La clave
  maestra también funciona, pero puede cambiarlo todo.

## Configuración

- **Dirección**: la dirección del proxy, con su puerto, p. ej.
  `http://192.168.1.20:4000`. También se acepta la dirección de la interfaz de
  administración (`/ui`) o de la base compatible con OpenAI (`/v1`).
- **Clave de administración**: véase arriba. Solo se envía al proxy y nunca se
  escribe en los registros.
- **Claves y equipos que seguir**: sus alias o identificadores, separados por
  comas (20 como máximo). Una clave se escribe con su alias, su nombre corto
  (`sk-...abcd`) o el inicio de su hash. Vacío: cada clave y cada equipo con
  presupuesto máximo.
- **Intervalo de lectura de gastos**: de 1 minuto a 1 hora (5 minutos por
  defecto). Seis solicitudes ligeras cada vez; no se llama a ningún modelo.
- **Control de estado de los modelos**: nunca, cada 15 minutos, cada hora (por
  defecto) o cada 6 horas. Véase «Costes y límites».
- **Idioma de los nombres**: el idioma de los nombres de los nuevos
  dispositivos y funciones, y de los mensajes de las escenas.

**Probar la conexión** lee el proxy al instante e indica su versión, los
modelos, los gastos, las claves y equipos encontrados, las entradas de la lista
que no corresponden a nada y el último control de estado.

## Dispositivos

Abra la pestaña **Descubrir** de la integración y añada los dispositivos que
desee.

| Dispositivo               | Funciones                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| LiteLLM                   | En línea, Versión, Gasto de hoy, del mes, en 30 días, Modelos, Modelos operativos y con fallos |
| Clave / equipo de LiteLLM | Gasto, y con presupuesto: Presupuesto máximo, Presupuesto restante, Presupuesto consumido (%)  |

Los días y meses son los de los registros de gasto de LiteLLM (UTC). El gasto
de una clave o equipo es el que muestra LiteLLM: desde su creación, o desde el
último reinicio de su presupuesto cuando tiene una duración de presupuesto. Una
clave o equipo que recibe un presupuesto más tarde se propone con sus nuevas
funciones en la pestaña Descubrir («Actualizar»).

## Escenas

### Disparadores

- **Modelo de LiteLLM con fallos**: un modelo que respondía falla el control de
  estado. Una vez por fallo, nunca en el primer control tras el inicio de la
  integración. Filtro: el nombre del modelo (vacío: todos). Variables: modelo,
  modelo del proveedor, error.
- **Umbral de presupuesto de LiteLLM alcanzado**: el gasto de una clave o
  equipo seguido alcanza el 50, 80, 90 o 100 % de su presupuesto máximo. Una vez
  por cruce, nunca en la primera lectura; de nuevo tras un reinicio del
  presupuesto. Filtros: la clave o el equipo, el umbral. Variables: clave o
  equipo, umbral, presupuesto consumido, gasto, presupuesto máximo.

Para reaccionar a la pasarela sin conexión, use la función «En línea» del
dispositivo LiteLLM en un disparador de dispositivo.

### Acciones

- **Leer los gastos de LiteLLM**: lee el proxy ahora y devuelve el gasto de
  hoy, del mes y de 30 días, y, si se elige una clave o equipo, su gasto, su
  presupuesto máximo, el presupuesto restante y la parte consumida. Ejemplo:
  cada lunes, enviar «LiteLLM: `spend_month` $ este mes». Falla, con el motivo,
  cuando no se puede leer el proxy.

## Panel

El widget **LiteLLM** muestra el gasto de hoy y del mes, el número de modelos
con fallos, la pasarela (en línea, versión), los modelos con fallos por su
nombre y el presupuesto de cada clave y equipo seguido (o de los elegidos), en
verde, en naranja desde el 80 % y en rojo desde el 100 %. Cada bloque puede
ocultarse en los ajustes del widget, al igual que el botón **Actualizar**.

## Costes y límites

- **Un control de estado llama a cada modelo**: LiteLLM envía una breve
  solicitud a cada uno, lo que cuesta un poco en los proveedores de pago. Elija
  un intervalo lento, o «Nunca». Si el proxy usa
  `background_health_checks: true`, la integración lee su último resultado en
  su lugar, sin coste.
- El gasto de 30 días y por día procede de la vista de 30 días de LiteLLM: la
  pasarela no tiene un total desde el origen.
- Se siguen 20 claves y equipos como máximo. Se leen 10 000 claves como máximo.
- Solo lectura: la integración nunca cambia nada en LiteLLM.
- Sin relación con BerriAI ni con el proyecto LiteLLM.

## Solución de problemas

- **«Esta clave no es de administración»**: es una clave virtual simple. Use
  una clave de un usuario `proxy_admin_viewer`, o la clave maestra.
- **«LiteLLM no tiene base de datos»**: configure `DATABASE_URL` en el proxy
  para ver gastos, claves y equipos.
- **«Esta dirección no responde como LiteLLM Proxy»**: compruebe el puerto
  (4000 por defecto) y la ruta, si el proxy está detrás de un proxy inverso.
- **Falta una clave o equipo**: «Probar la conexión» enumera las entradas de la
  lista que no corresponden a nada; compruebe el alias.
- Más detalles en los registros de la integración (`LOG_LEVEL=debug`).
