/* cases.js — la "versión larga" de algunos proyectos. Sale de los textos de Nano en Behance y en su Framer.
   ⚠ Revisalos: son tus palabras reordenadas, sin números ni resultados inventados. Para sumar un caso: otra entrada con el id del proyecto.
   La traducción al español de cada frase vive en es.js (misma frase en inglés como clave). */
(function () {
  var CASES = {
    'google-skills': {
      facts: [['Year', '2025'], ['Scope', 'Concept · Visual identity'], ['Tools', 'Illustrator · Photoshop · Lightroom · Figma']],
      blocks: [
        ['The brief', 'Google Skills needed a campaign identity of its own: fresh and approachable, and still unmistakably Google.'],
        ['The process', 'It started with a moodboard and a round of design explorations. From there I narrowed everything down to a few rules: bold compositions, clear typography and a vibrant palette.'],
        ['The hard part', 'Staying inside Google’s brand spirit while giving the campaign its own voice. Every shape and colour had to feel new and familiar at once.'],
        ['The result', 'A cohesive identity carried from concept to execution: social posts, ads and campaign graphics that read as one family.'],
      ],
    },
    'netflix-ads': {
      facts: [['Year', '2025'], ['Duration', '2 months'], ['Industry', 'Streaming']],
      blocks: [
        ['The brief', 'Slides for a Netflix Ads conference in Brazil: a lot of sessions, speakers and data, and a room that had to follow all of it.'],
        ['The approach', 'One clear, consistent system. The agenda is easy to follow, session highlights stand out and the key information is quick to find on every slide.'],
        ['The hard part', 'Balancing a modern, minimal look with the sheer amount of session and speaker information. It took several rounds of iteration to keep it readable.'],
        ['The result', 'A deck with clean typography, room to breathe and a cohesive palette, aligned with Netflix’s brand identity.'],
      ],
    },
    'chevy-ev': {
      facts: [['Year', '2025'], ['Duration', '3 weeks'], ['Industry', 'Cars']],
      blocks: [
        ['The brief', 'The launch of a brand new model, the Equinox EV. The goal was bold, dynamic visuals that capture attention and lift the brand’s presence.'],
        ['The idea', 'A 3D concept built on a spiral-like form that carries motion and energy, set against a sleek gradient. Smooth, flowing curves give it depth and a sense of forward momentum.'],
        ['The hard part', 'Balancing organic curves with the precision of 3D so the motion feels fluid, never mechanical. And keeping the colours vibrant against the gradient without overpowering the composition.'],
        ['The result', 'A piece that blends modern digital aesthetics with organic forms: clean composition, impactful typography and a palette that reflects the innovation of the new Equinox EV.'],
      ],
    },
  };
  window.NANO.projects.forEach(function (p) { if (CASES[p.id]) p.case = CASES[p.id]; });
})();
