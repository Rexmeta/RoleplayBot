import { useRef, useEffect } from 'react';

export interface SpeechParticleConfig {
  centerYRatio: number;
  baseRadiusRatio: number;
  maxRadiusScale: number;
  attackFactor: number;
  releaseFactor: number;
  numWaves: number;
  waveSpeed: number;
  activeAlphaBase: number;
  activeAlphaAmp: number;
  auroraColors: ReadonlyArray<readonly [number, number, number]>;
  pulseSpeed: number;
  pulseAlphaBase: number;
  pulseAlphaAmp: number;
  pulseStops: readonly [string, string, string];
  ringThreshold: number;
  ringSpeed: number;
  ringPhaseStep: number;
  ringPeriod: number;
  ringRadiusBase: number;
  ringAlphaScale: number;
  ringStrokeRgb: string;
  testId: string;
}

export interface SpeechParticleLayerProps {
  amplitude: number;
  isActive: boolean;
  className?: string;
  config: SpeechParticleConfig;
}

export function SpeechParticleLayer({ amplitude, isActive, className = '', config }: SpeechParticleLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  const smoothedAmpRef = useRef(0);
  const timeRef = useRef(0);
  const amplitudeRef = useRef(amplitude);
  const isActiveRef = useRef(isActive);

  amplitudeRef.current = amplitude;
  isActiveRef.current = isActive;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resizeCanvas = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (rect) {
        canvas.width = rect.width;
        canvas.height = rect.height;
      }
    };

    const rafId = requestAnimationFrame(() => resizeCanvas());
    const observer = new ResizeObserver(() => resizeCanvas());
    if (canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isActive && smoothedAmpRef.current < 0.01) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let cancelled = false;
    const animate = () => {
      if (cancelled) return;
      if (canvas.width === 0 || canvas.height === 0) {
        animationRef.current = requestAnimationFrame(animate);
        return;
      }

      timeRef.current += 0.016;
      const time = timeRef.current;
      const targetAmp = amplitudeRef.current;
      const active = isActiveRef.current;
      const currentAmp = smoothedAmpRef.current;
      const factor = targetAmp > currentAmp ? config.attackFactor : config.releaseFactor;
      smoothedAmpRef.current = currentAmp + (targetAmp - currentAmp) * factor;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const amp = smoothedAmpRef.current;
      if (!active && amp < 0.01) {
        animationRef.current = null;
        return;
      }

      const centerX = canvas.width / 2;
      const centerY = canvas.height * config.centerYRatio;
      const baseRadius = Math.min(canvas.width, canvas.height) * config.baseRadiusRatio;
      const maxRadius = baseRadius * (1 + amp * config.maxRadiusScale);

      for (let w = 0; w < config.numWaves; w++) {
        const phaseOffset = (w / config.numWaves) * Math.PI * 2;
        const waveAmp = 0.6 + 0.4 * Math.sin(time * config.waveSpeed + phaseOffset);
        const waveRadius = baseRadius + (maxRadius - baseRadius) * waveAmp * (0.4 + 0.6 * amp);
        const alpha = active
          ? (config.activeAlphaBase + amp * config.activeAlphaAmp) * waveAmp
          : 0.015 * waveAmp;
        const [r, g, b] = config.auroraColors[w % config.auroraColors.length];

        const gradient = ctx.createRadialGradient(centerX, centerY, waveRadius * 0.2, centerX, centerY, waveRadius);
        gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha * 0.5})`);
        gradient.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${alpha})`);
        gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.beginPath();
        ctx.arc(centerX, centerY, waveRadius, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();
      }

      if (active && amp > 0.05) {
        const pulseRadius = baseRadius * (0.7 + amp * 0.5 + 0.2 * Math.sin(time * config.pulseSpeed));
        const pulseAlpha = config.pulseAlphaBase + amp * config.pulseAlphaAmp;
        const pulseGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, pulseRadius);
        pulseGradient.addColorStop(0, `rgba(${config.pulseStops[0]}, ${pulseAlpha})`);
        pulseGradient.addColorStop(0.6, `rgba(${config.pulseStops[1]}, ${pulseAlpha * 0.6})`);
        pulseGradient.addColorStop(1, `rgba(${config.pulseStops[2]}, 0)`);

        ctx.beginPath();
        ctx.arc(centerX, centerY, pulseRadius, 0, Math.PI * 2);
        ctx.fillStyle = pulseGradient;
        ctx.fill();
      }

      if (active && amp > config.ringThreshold) {
        for (let r = 0; r < 2; r++) {
          const ringPhase = (time * config.ringSpeed + r * config.ringPhaseStep) % config.ringPeriod;
          const ringRadius = baseRadius * (config.ringRadiusBase + ringPhase * 1.2 * (0.5 + amp * 0.5));
          const ringAlpha = Math.max(0, (1 - ringPhase / config.ringPeriod) * amp * config.ringAlphaScale);
          ctx.beginPath();
          ctx.arc(centerX, centerY, ringRadius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${config.ringStrokeRgb}, ${ringAlpha})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
    };
  }, [isActive, config]);

  return (
    <canvas
      ref={canvasRef}
      className={`absolute inset-0 pointer-events-none ${className}`}
      style={{ zIndex: 10 }}
      data-testid={config.testId}
    />
  );
}
