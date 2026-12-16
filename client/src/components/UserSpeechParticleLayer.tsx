import { SpeechParticleLayer, type SpeechParticleConfig } from './SpeechParticleLayer';

const USER_PARTICLE_CONFIG: SpeechParticleConfig = {
  centerYRatio: 0.85,
  baseRadiusRatio: 0.14,
  maxRadiusScale: 2.2,
  attackFactor: 0.5,
  releaseFactor: 0.15,
  numWaves: 4,
  waveSpeed: 2,
  activeAlphaBase: 0.05,
  activeAlphaAmp: 0.14,
  auroraColors: [
    [34, 197, 94],
    [16, 185, 129],
    [74, 222, 128],
    [52, 211, 153],
    [5, 150, 105],
  ],
  pulseSpeed: 8,
  pulseAlphaBase: 0.1,
  pulseAlphaAmp: 0.12,
  pulseStops: ['110, 231, 183', '34, 197, 94', '5, 150, 105'],
  ringThreshold: 0.1,
  ringSpeed: 1.2,
  ringPhaseStep: 0.4,
  ringPeriod: 1.0,
  ringRadiusBase: 0.5,
  ringAlphaScale: 0.1,
  ringStrokeRgb: '34, 197, 94',
  testId: 'user-speech-particle-canvas',
};

interface UserSpeechParticleLayerProps {
  amplitude: number;
  isActive: boolean;
  className?: string;
}

export function UserSpeechParticleLayer(props: UserSpeechParticleLayerProps) {
  return <SpeechParticleLayer {...props} config={USER_PARTICLE_CONFIG} />;
}
