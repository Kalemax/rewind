export function RulesSummary({ open }: { open?: boolean }) {
  return (
    <details className="rules panel" open={open}>
      <summary>How to play</summary>
      <ol>
        <li>Two teams (1v1 or 2v2). Each team starts with one revealed song on its timeline and 1 token.</li>
        <li>On your turn, spin a song. Drag the mystery card into your timeline (or tap a gap) where you think its release year belongs, then confirm.</li>
        <li>Right spot: you keep the card. Wrong spot: it's discarded… unless it gets stolen.</li>
        <li>Want a token? Type the song title <em>and</em> artist before you confirm. Get both right to earn 1 token (max 5), even if your placement is wrong.</li>
        <li>Once the other team confirms, you can spend 1 token to steal: pick a different spot on their timeline. If they were wrong and you're right, the card goes on <em>your</em> timeline. If they were right, your token is lost.</li>
        <li>Have 3 tokens? On your turn you can spend them to have the song placed in the right spot for you, no guessing needed (and it can't be stolen).</li>
        <li>
          The first team to reach the target number of cards wins, but both teams always get the same number of turns. If the team
          that went first gets there and the other team is one card behind, the other team gets a redemption turn to tie it up.
          A tie means overtime: you now need one more card, and the same equal-turns rule applies until there's a clear winner.
        </li>
      </ol>
      <p className="muted small">
        Solo mode: one player, no steals. Fill your timeline to the target with as few wrong placements (mistakes) as possible.
      </p>
    </details>
  );
}
