'use strict';

/**
 * Base contract for all Guide Mode SmartStepsProvider implementations
 * (Route A local heuristics, Route B prompt bundle import, Route C user API).
 */
class SmartStepsProvider {
  constructor(id, route) {
    this.id = id;
    this.route = route;
  }

  async process(_guide, _opts = {}) {
    throw new Error('SmartStepsProvider.process() must be implemented by subclass.');
  }
}

module.exports = { SmartStepsProvider };
