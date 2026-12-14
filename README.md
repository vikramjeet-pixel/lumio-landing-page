# Lumio Landing Page

Gen Z investing learning platform landing page. Static site, deployed on Vercel:
https://lumio-landing-page-eight.vercel.app

## File architecture

```
index.html            Page structure only (markup)
css/
  styles.css          All design / styling
js/
  sound-config.js     SOUND SETTINGS — change song, volume, sound on/off here
  main.js             Page logic (intro, typing, strap, calculator, waitlist)
  lang/
    en.js             English text (reveal questions, hero, buttons)
    hi.js             Hindi text
    pa.js             Punjabi text
assets/               Put your own song file here (e.g. lumio-theme.mp3)
```

## How to change things

- **Sound / song:** edit `js/sound-config.js`. Put your song in `assets/`
  and set `audioSrc: "assets/your-song.mp3"`. Empty = built-in chant.
  `soundOnByDefault: true` = sound starts ON.
- **Text in a language:** edit that language's file in `js/lang/`.
  The reveal questions are the `questions` list (3 questions).
- **Add a new language:** copy `js/lang/en.js` to `js/lang/xx.js`, translate,
  add a `<script src="js/lang/xx.js"></script>` line and a switcher button
  in `index.html`.
- **Design:** `css/styles.css`.

Push to `main` and Vercel redeploys automatically.
