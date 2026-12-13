'use strict';

class TranscriptionProvider {
  constructor(id = 'transcription-provider') {
    this.id = id;
  }

  async transcribe(_audioPath) {
    return null;
  }
}

class NullTranscriptionProvider extends TranscriptionProvider {
  constructor() {
    super('none');
  }

  async transcribe(_audioPath) {
    return null;
  }
}

module.exports = {
  TranscriptionProvider,
  NullTranscriptionProvider
};
