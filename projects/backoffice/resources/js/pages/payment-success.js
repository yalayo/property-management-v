'use strict';

Object.defineProperty(exports, '__esModule', {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i['return']) _i['return'](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError('Invalid attempt to destructure non-iterable instance'); } }; })();

exports['default'] = PaymentSuccess;

var _react = require('react');

var _wouter = require('wouter');

var _componentsUiCard = require("../components/ui/card");

var _componentsUiButton = require("../components/ui/button");

var _lucideReact = require("lucide-react");

var _libQueryClient = require("../lib/queryClient");

var _hooksUseToast = require("../hooks/use-toast");

function PaymentSuccess() {
  var _this = this;

  var _useState = (0, _react.useState)(true);

  var _useState2 = _slicedToArray(_useState, 2);

  var isLoading = _useState2[0];
  var setIsLoading = _useState2[1];

  var _ref = _react.useState < string | null > null;

  var _ref2 = _slicedToArray(_ref, 2);

  var paymentStatus = _ref2[0];
  var setPaymentStatus = _ref2[1];

  var _ref3 = _react.useState < string > "your selected plan";

  var _ref32 = _slicedToArray(_ref3, 2);

  var tierName = _ref32[0];
  var setTierName = _ref32[1];

  var _ref4 = _react.useState < string | null > null;

  var _ref42 = _slicedToArray(_ref4, 2);

  var tierId = _ref42[0];
  var setTierId = _ref42[1];

  var _ref5 = _react.useState < string | null > null;

  var _ref52 = _slicedToArray(_ref5, 2);

  var error = _ref52[0];
  var setError = _ref52[1];

  var _useToast = (0, _hooksUseToast.useToast)();

  var toast = _useToast.toast;

  var _useLocation = (0, _wouter.useLocation)();

  var _useLocation2 = _slicedToArray(_useLocation, 2);

  var navigate = _useLocation2[1];

  (0, _react.useEffect)(function () {
    var checkPaymentStatus = function checkPaymentStatus() {
      var url, paymentIntentId, redirectStatus, tier;
      return regeneratorRuntime.async(function checkPaymentStatus$(context$3$0) {
        while (1) switch (context$3$0.prev = context$3$0.next) {
          case 0:
            context$3$0.prev = 0;
            url = new URL(window.location.href);
            paymentIntentId = url.searchParams.get("payment_intent");
            redirectStatus = url.searchParams.get('redirect_status');
            tier = url.searchParams.get('tier');

            if (paymentIntentId) {
              context$3$0.next = 9;
              break;
            }

            setError("Payment information not found in URL");
            setIsLoading(false);
            return context$3$0.abrupt('return');

          case 9:
            if (!(redirectStatus !== 'succeeded')) {
              context$3$0.next = 13;
              break;
            }

            setError("Payment was not successful. Please try again or contact support.");
            setIsLoading(false);
            return context$3$0.abrupt('return');

          case 13:
            if (!tier) {
              context$3$0.next = 25;
              break;
            }

            setTierId(tier);

            // Set tier name for display
            if (tier === 'done_by_you') {
              setTierName('Done By You');
            } else if (tier === 'done_with_you') {
              setTierName('Done With You');
            } else if (tier === 'done_for_you') {
              setTierName('Done For You');
            }

            // Update the user's tier in the database
            context$3$0.prev = 16;
            context$3$0.next = 19;
            return regeneratorRuntime.awrap((0, _libQueryClient.apiRequest)('POST', '/api/update-user-tier', { tier: tier }));

          case 19:
            console.log('User tier updated successfully');
            context$3$0.next = 25;
            break;

          case 22:
            context$3$0.prev = 22;
            context$3$0.t0 = context$3$0['catch'](16);

            console.error('Failed to update user tier:', context$3$0.t0);
            // Continue with the success page even if tier update fails

          case 25:

            // Set payment status based on redirect status
            setPaymentStatus(redirectStatus);

            // Show success toast
            toast({
              title: "Payment Successful",
              description: "Thank you for your purchase!"
            });

            setIsLoading(false);
            context$3$0.next = 35;
            break;

          case 30:
            context$3$0.prev = 30;
            context$3$0.t1 = context$3$0['catch'](0);

            console.error("Error checking payment status:", context$3$0.t1);
            setError("An error occurred while verifying your payment");
            setIsLoading(false);

          case 35:
          case 'end':
            return context$3$0.stop();
        }
      }, null, _this, [[0, 30], [16, 22]]);
    };

    checkPaymentStatus();
  }, [toast]);

  if (isLoading) {
    return React.createElement(
      'div',
      { className: 'h-screen flex items-center justify-center' },
      React.createElement(
        'div',
        { className: 'flex flex-col items-center gap-4' },
        React.createElement(_lucideReact.Loader2, { className: 'w-8 h-8 animate-spin text-primary' }),
        React.createElement(
          'p',
          null,
          'Verifying your payment...'
        )
      )
    );
  }

  if (error) {
    return React.createElement(
      'div',
      { className: 'container mx-auto py-10' },
      React.createElement(
        _componentsUiCard.Card,
        { className: 'max-w-[600px] mx-auto' },
        React.createElement(
          _componentsUiCard.CardHeader,
          null,
          React.createElement(
            _componentsUiCard.CardTitle,
            null,
            'Payment Verification Failed'
          ),
          React.createElement(
            _componentsUiCard.CardDescription,
            null,
            'We encountered an issue while verifying your payment'
          )
        ),
        React.createElement(
          _componentsUiCard.CardContent,
          null,
          React.createElement(
            'p',
            { className: 'text-destructive' },
            error
          )
        ),
        React.createElement(
          _componentsUiCard.CardFooter,
          { className: 'flex justify-between' },
          React.createElement(
            _componentsUiButton.Button,
            { variant: 'outline', onClick: function () {
                return navigate("/");
              } },
            'Return Home'
          ),
          React.createElement(
            _componentsUiButton.Button,
            { onClick: function () {
                return navigate("/checkout");
              } },
            'Try Again'
          )
        )
      )
    );
  }

  return React.createElement(
    'div',
    { className: 'container mx-auto py-10' },
    React.createElement(
      _componentsUiCard.Card,
      { className: 'max-w-[600px] mx-auto' },
      React.createElement(
        _componentsUiCard.CardHeader,
        { className: 'text-center' },
        React.createElement(_lucideReact.CheckCircle, { className: 'w-16 h-16 mx-auto text-primary mb-4' }),
        React.createElement(
          _componentsUiCard.CardTitle,
          null,
          'Payment Successful!'
        ),
        React.createElement(
          _componentsUiCard.CardDescription,
          null,
          'Thank you for your purchase. Your payment has been processed successfully.'
        )
      ),
      React.createElement(
        _componentsUiCard.CardContent,
        { className: 'text-center' },
        React.createElement(
          'div',
          { className: 'bg-muted/50 p-4 rounded-lg mb-6' },
          React.createElement(
            'h3',
            { className: 'text-lg font-medium mb-2' },
            tierName,
            ' Plan Activated'
          ),
          React.createElement(
            'p',
            null,
            'You now have full access to all features included in the ',
            tierName,
            ' plan. Your account has been upgraded immediately.'
          )
        ),
        React.createElement(
          'p',
          { className: 'mb-4' },
          'You will receive a confirmation email shortly with your purchase details. If you have any questions about your purchase, please contact our support team.'
        ),
        React.createElement(
          'div',
          { className: 'flex flex-col gap-2 text-sm text-muted-foreground mt-6' },
          React.createElement(
            'p',
            null,
            'Payment Status: ',
            React.createElement(
              'span',
              { className: 'font-semibold' },
              paymentStatus
            )
          ),
          tierId && React.createElement(
            'p',
            null,
            'Plan ID: ',
            React.createElement(
              'span',
              { className: 'font-mono text-xs' },
              tierId
            )
          )
        )
      ),
      React.createElement(
        _componentsUiCard.CardFooter,
        { className: 'flex justify-center gap-4' },
        React.createElement(
          _componentsUiButton.Button,
          { variant: 'outline', onClick: function () {
              return navigate("/");
            } },
          'Return Home'
        ),
        React.createElement(
          _wouter.Link,
          { href: '/dashboard' },
          React.createElement(
            _componentsUiButton.Button,
            null,
            'Go to Dashboard'
          )
        )
      )
    )
  );
}

module.exports = exports['default'];

// Get the payment intent ID and tier from the URL query parameters

// Set the tier information based on the tier ID