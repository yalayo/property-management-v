"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.getStripe = getStripe;

var _stripeStripeJs = require("@stripe/stripe-js");

// Public keys are safe to include client-side.
// Use test key in dev, live key in prod.
var STRIPE_PUBLIC_KEY_DEV = "pk_test_51TAVxzPPxtRLtqH5dh1XbriAke1cBFOIbEVcfbNqE4lah9JkVFc5oZsq0yxvT1vtddLy5iIIOOsF2EvcFBcknCdR00gpJpHmoV";
var STRIPE_PUBLIC_KEY_PROD = "pk_live_51JPU6JACoBzNYHXtV5BAADS6fdG16WNxQDIW8FLJBNaXBciY800hIglZ1UwODdwb2jCNKpZVNM5Lzeh3boyXA3E800U33kOH5s";

function getPublicKey() {
  var host = typeof window !== "undefined" ? window.location.host : "";
  return host.includes("miete.busqandote.com") ? STRIPE_PUBLIC_KEY_PROD : STRIPE_PUBLIC_KEY_DEV;
}

var stripePromise = null;

function getStripe() {
  if (!stripePromise) {
    stripePromise = (0, _stripeStripeJs.loadStripe)(getPublicKey());
  }
  return stripePromise;
}