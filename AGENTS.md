# Instrucciones del proyecto

<!-- telegram-notify:start -->
## Avisos de progreso por Telegram

El usuario no siempre está delante: dile cómo va este proyecto con el bot compartido
(el nombre del proyecto se detecta solo).

```bash
bun "$HOME/.config/freebuff-desktop/notify-bot/notify.ts" --level start "Empiezo con ..."
```

Avisa siempre:
1. Al empezar una tarea o bloque de trabajo importante (`--level start`).
2. Tras cada avance relevante, en lenguaje sencillo y sin jerga (`--level success`).
3. Ante un problema, bloqueo o decisión que necesite al usuario (`--level warn` o `--level error`).
4. Al terminar la tarea o la sesión (`--level done`), resumiendo lo hecho y lo pendiente.

Reglas: mensajes de 1–3 frases en español, un aviso por hito y no interrumpir la
tarea si el bot no está configurado (avísalo al final).
<!-- telegram-notify:end -->
