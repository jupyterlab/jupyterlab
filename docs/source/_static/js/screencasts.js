/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

document.addEventListener('DOMContentLoaded', () => {
  for (const figure of document.querySelectorAll('figure.jp-screencast')) {
    const video = figure.querySelector('video');
    const track = video.querySelector('track');
    const steps = figure.querySelector('details');

    // The small WebVTT track doubles as a transcript without loading the movie.
    const showSteps = () => {
      const cues = track.track.cues;
      if (!cues?.length) {
        return;
      }
      const list = document.createElement('ol');
      for (const cue of cues) {
        // Leave the bottom of the recording clear for keyboard shortcuts.
        cue.snapToLines = false;
        cue.line = 3;
        const seconds = Math.floor(cue.startTime);
        const stamp = document.createElement('span');
        stamp.textContent = `${Math.floor(seconds / 60)}:${String(
          seconds % 60
        ).padStart(2, '0')}`;
        const button = document.createElement('button');
        button.type = 'button';
        button.append(stamp, cue.text);
        button.addEventListener('click', () => {
          // Seeking exactly to a shared cue boundary can leave both captions visible in Chromium.
          video.currentTime = cue.startTime === 0 ? 0 : cue.startTime + 0.05;
          video.play().catch(() => video.focus());
        });
        const item = document.createElement('li');
        item.append(button);
        list.append(item);
      }
      steps.append(list);
      steps.hidden = false;
    };

    if (track.readyState === HTMLTrackElement.LOADED) {
      showSteps();
    } else {
      track.addEventListener('load', showSteps, { once: true });
      if (track.track.mode === 'disabled') {
        track.track.mode = 'hidden';
      }
    }
  }
});
