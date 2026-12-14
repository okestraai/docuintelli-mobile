import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import CaptureIntro from '../../src/components/explain/CaptureIntro';

export default function CaptureScreen() {
  const { auto } = useLocalSearchParams<{ auto?: string }>();
  return <CaptureIntro auto={auto === '1'} />;
}
