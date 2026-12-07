# Mails del sistema desde Gmail

Los avisos del sistema (foto de la semana, vencimientos, certificados a los clientes, pedidos a los choferes) salen desde
una cuenta de Gmail de Serco, sin dominio propio. Gmail deja mandar hasta unos 500 mails por día.
Si algún día Serco tiene dominio propio, se puede volver a Resend (ver AVISOS.md): sin SMTP_USER y SMTP_PASS, el sistema usa Resend.

## 1. Contraseña de aplicación de Gmail · 5 min

Se hace con la cuenta que va a mandar los mails (por ejemplo `ambientalserco@gmail.com`). Si ya creaste una para el SMTP de
Supabase (invitaciones y "olvidé mi contraseña"), podés usar la misma.

1. Entrá a https://myaccount.google.com/security con esa cuenta y activá la **Verificación en 2 pasos** (si no estaba).
2. Entrá a https://myaccount.google.com/apppasswords, nombre `Gestion Serco`, **Crear**.
3. Muestra una clave de 16 letras. Copiala: no se vuelve a mostrar. No la mandes por chat ni por mail.

## 2. Cargarla en Supabase · 2 min

En PowerShell, en `C:\Apps\sgrp2`, un comando por vez (con tu mail y tu clave, sin espacios en la clave):
```
npx supabase secrets set --project-ref cohvhjodbzuqbcynfrrc SMTP_USER=ambientalserco@gmail.com
npx supabase secrets set --project-ref cohvhjodbzuqbcynfrrc SMTP_PASS=LACLAVEDE16LETRAS
cls
```
El nombre que ven los destinatarios sale de `MAIL_DE` ("Serco Ambiental"); la dirección es siempre la de la cuenta de Gmail.

## 3. Publicar las funciones · 2 min

```
npx supabase functions deploy avisos usuarios --project-ref cohvhjodbzuqbcynfrrc --use-api
npx supabase functions deploy certificado-chofer --project-ref cohvhjodbzuqbcynfrrc --use-api --no-verify-jwt
```

## 4. Probar

Configuración → Avisos por mail → **"Mandarme un mail de prueba"**: el mail tiene que decir "Sale por: Gmail (…)".
Si falla, el mensaje dice por qué (por ejemplo, "Gmail no aceptó el usuario o la contraseña de aplicación").
