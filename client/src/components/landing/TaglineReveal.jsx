import { useEffect, useRef, useState } from 'react';

/**
 * Large tagline whose words move from a muted tone to full ink one at a time as they cross a
 * trigger line (landing-page-design B11). Scroll work is throttled through requestAnimationFrame.
 * Under reduced motion every word shows at full color immediately.
 */
export default function TaglineReveal({ lines }) {
  const ref = useRef(null);
  const [lit, setLit] = useState(0);
  const words = lines.flatMap((line, li) => line.split(' ').map((w, wi) => ({ w, li, key: `${li}-${wi}` })));

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLit(words.length);
      return undefined;
    }
    let frame = 0;
    let max = 0;
    const update = () => {
      frame = 0;
      const spans = el.querySelectorAll('[data-word]');
      const trigger = window.innerHeight * 0.62;
      let count = 0;
      spans.forEach((sp) => {
        if (sp.getBoundingClientRect().top < trigger) count += 1;
      });
      // Words only ever light up; scrolling back does not dim them again.
      if (count > max) {
        max = count;
        setLit(count);
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [words.length]);

  return (
    <h2 ref={ref} className="heading-4 mx-auto max-w-[680px] text-center sm:heading-3">
      {lines.map((line, li) => (
        <span key={li} className="block">
          {words
            .filter((x) => x.li === li)
            .map((x) => {
              const index = words.indexOf(x);
              return (
                <span
                  key={x.key}
                  data-word
                  className="transition-colors duration-500 ease-out"
                  style={{ color: index < lit ? '#1c1917' : 'rgb(28 25 23 / 28%)' }}
                >
                  {x.w}{' '}
                </span>
              );
            })}
        </span>
      ))}
    </h2>
  );
}
