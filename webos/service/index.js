'use strict';
// webOS JS service entry (SPEC 4.4). All logic lives in fetcher.js. No logging of request URLs.
var Service = require('webos-service');
var fetcher = require('./fetcher');

var SERVICE_ID = 'io.github.jonathanmercutio2013.stremioenhancedtv.service';
var service = new Service(SERVICE_ID);
var handlers = fetcher.createHandlers();

function respond(message, promise) {
  promise.then(function (r) { message.respond(r); }, function () {
    message.respond({ returnValue: false, errorCode: 'NETWORK', errorText: 'Internal error' });
  });
}

function guard(message, fn) {
  if (!fetcher.isCallerAllowed(message)) {
    message.respond({ returnValue: false, errorCode: 'FORBIDDEN', errorText: 'Caller not allowed' });
    return;
  }
  fn();
}

service.register('ping', function (message) {
  guard(message, function () { respond(message, handlers.ping()); });
});

service.register('fetchText', function (message) {
  guard(message, function () { respond(message, handlers.fetchText(message.payload)); });
});
