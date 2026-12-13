package com.docuintelli.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle

// "Explain with DocuIntelli" in the text-selection menu: hands the selection to the app as a text share.
class ProcessTextActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val text = intent?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
    if (!text.isNullOrBlank()) {
      startActivity(Intent(this, MainActivity::class.java).apply {
        action = Intent.ACTION_SEND
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
        putExtra(Intent.EXTRA_TITLE, "docuintelli:select")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
    }
    finish()
  }
}
