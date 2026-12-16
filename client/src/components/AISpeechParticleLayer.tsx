import { SpeechParticleLayer, type SpeechParticleConfig } from './SpeechParticleLayer';

const AI_PARTICLE_CONFIG: SpeechParticleConfig = {
  centerYRatio: 0.28,
  baseRadiusRatio: 0.18,
  maxRadiusScale: 2.5,
  attackFactor: 0.4,
  releaseFactor: 0.1,
  numWaves: 5,
  waveSpeed: 1.5,
  activeAlphaBase: 0.04,
  activeAlphaAmp: 0.12,
  auroraColors: [
    [99, 102, 241],
    [139, 92, 246],
    [168, 85, 247],
    [192, 132, 252],
    [79, 70, 229],
  ],
  pulseSpeed: 6,
  pulseAlphaBase: 0.08,
  pulseAlphaAmp: 0.1,
  pulseStops: ['192, 132, 252', '139, 92, 246', '99, 102, 241'],
  ringThreshold: 0.15,
  ringSpeed: 0.8,
  ringPhaseStep: 0.5,
  ringPeriod: 1.2,
  ringRadiusBase: 0.6,
  ringAlphaScale: 0.08,
  ringStrokeRgb: '168, 85, 247',
  testId: 'ai-speech-particle-canvas',
};

interface AISpeechParticleLayerProps {
  amplitude: number;
  isActive: boolean;
  className?: string;
}

export function AISpeechParticleLayer(props: AISpeechParticleLayerProps) {
  return <SpeechParticleLayer {...props} config={AI_PARTICLE_CONFIG} />;
}
