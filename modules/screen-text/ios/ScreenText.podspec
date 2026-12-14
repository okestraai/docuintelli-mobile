Pod::Spec.new do |s|
  s.name           = 'ScreenText'
  s.version        = '1.0.0'
  s.summary        = 'Reads the text in a screenshot on the device with Apple Vision.'
  s.author         = 'DocuIntelli'
  s.homepage       = 'https://docuintelli.com'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'Vision'
  s.source_files   = '**/*.swift'
end
