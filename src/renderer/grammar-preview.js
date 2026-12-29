// Align words and punctuation so insertions don't highlight every later word.
function showCorrection(element, original, corrected) {
  const tokens = (value) => value.match(/[\p{L}\p{M}\p{N}’']+|\s+|./gu) || [];
  const before = tokens(original);
  const after = tokens(corrected);
  element.replaceChildren();
  if (before.length * after.length > 250000) {
    element.textContent = corrected;
    return;
  }
  const lengths = Array.from({ length: before.length + 1 },
    () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i][j] = before[i] === after[j]
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (j < after.length) {
    if (before[i] === after[j]) {
      element.append(after[j++]);
      i++;
    } else if (i < before.length && lengths[i + 1][j] >= lengths[i][j + 1]) {
      i++;
    } else {
      const mark = document.createElement("mark");
      mark.textContent = after[j++];
      element.append(mark);
    }
  }
}
