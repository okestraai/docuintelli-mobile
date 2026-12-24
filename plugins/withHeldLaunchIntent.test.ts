import { holdLaunchIntent } from './withHeldLaunchIntent';

const template = 'package com.docuintelli.app\nimport expo.modules.splashscreen.SplashScreenManager\n\nclass MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {}\n}\n';

describe('withHeldLaunchIntent', () => {
  it('adds the hold once, with its imports', () => {
    const once = holdLaunchIntent(template);
    expect(once).toContain('override fun onNewIntent(intent: Intent)');
    expect(once).toContain('import com.facebook.react.ReactInstanceEventListener');
    expect(holdLaunchIntent(once)).toBe(once);
  });

  it('stops the build when MainActivity is not what it expects', () => {
    expect(() => holdLaunchIntent('package a\nclass Other {}\n')).toThrow('unexpected shape');
    expect(() => holdLaunchIntent(template.replace('fun onCreate(', 'fun onNewIntent('))).toThrow('already has onNewIntent');
  });
});
