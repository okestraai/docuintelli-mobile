import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import ExplainChat from '../../src/components/explain/ExplainChat';

export default function ExplainReadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ExplainChat key={id} readId={id} />;
}
