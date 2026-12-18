angular.module('myApp').controller('MainController', [
  '$scope',
  '$http',
  '$timeout',
  '$q',
  function($scope, $http, $timeout, $q) {

    const DEFAULT_PATIENT_DATA = {
      extraData: {
        clinical_notes: 'Patient has celiac disease and diabetes',
        allergies: 'pollen',
        medications: 'metformin, insulin'
      },
      fullName: 'John Doe',
      birthDate: '01/15/1980',
      phone: '+1 555-123-4567',
      address: '123 Main St, Example City, USA',
      // Drives the consent indicator in the SDK header (enabled per API key by Omniloy)
      signedConsent: {
        signed: true,
        date: '2025-03-01'
      }
    };

    // How many SDK events the dev console keeps on screen.
    const MAX_EVENT_LOG = 50;

    // How long to wait for the SDK script (the <script> tag in index.html) to
    // register the <sofia-sdk> element before reporting an error.
    const SDK_SCRIPT_TIMEOUT_MS = 15000;

    // Initialize scope variables
    // Loading state of everything the SDK needs: 'loading' | 'ready' | 'error'.
    // The <sofia-sdk> element only exists while this is 'ready': mountComponent()
    // creates it, configures it and only then adds it to the page.
    $scope.sdkStatus = 'loading';
    $scope.sdkError = '';
    // The error is about the credentials (shows who to contact for them).
    $scope.sdkErrorIsConfig = false;
    // The user clicked "Open" before everything was loaded: open as soon as it is.
    $scope.openRequested = false;
    $scope.componentInitialized = false;
    // The SDK script failed to load: the next attempt adds the <script> tag again.
    var sdkScriptFailed = false;
    // Dev console only: the template / patient data were edited by hand, so
    // "Retry" keeps them instead of replacing them with the loaded ones.
    var templateEdited = false;
    var patientDataEdited = false;
    $scope.getLastReportFn = null;
    $scope.reports = [];
    $scope.sdkEvents = [];
    $scope.sdkEventCount = 0;
    $scope.sdkEventsLog = '';

    // Configuration with defaults
    $scope.debug = false;
    $scope.templateObject = window.Template || {};
    $scope.templateExtrasObject = window.TemplateExtras || {};
    $scope.eventSubscriptions = window.EventSubscriptions || [];
    $scope.patientData = DEFAULT_PATIENT_DATA;
    $scope.lastExtras = null;

    // Editor states
    $scope.isEditingTemplate = false;
    $scope.isEditingPatientData = false;

    // Editor values
    $scope.templateString = JSON.stringify($scope.templateObject, null, 2);
    $scope.patientDataString = JSON.stringify($scope.patientData, null, 2);

    // Error states
    $scope.templateError = '';
    $scope.patientDataError = '';

    // Computed properties for component binding
    $scope.templateJson = JSON.stringify($scope.templateObject);
    $scope.patientDataJson = JSON.stringify($scope.patientData);

    /**
     * Handle reports from the component
     * @param {Object} report - The report object from the component
     */
    $scope.handleReport = function(report) {
      $scope.$evalAsync(function() {
        $scope.lastReport = report;
        $scope.reports.push(report);
      });
    };

    /**
     * Set the isOpen state with flexible input handling
     * @param {boolean|function} isOpenOrToggleFunction - State or toggle function
     */
    $scope.setIsOpen = function(isOpenOrToggleFunction) {
      let newIsOpen;

      if (typeof isOpenOrToggleFunction === 'function') {
        try {
          newIsOpen = !!isOpenOrToggleFunction($scope.isOpen);
        } catch (err) {
          newIsOpen = !$scope.isOpen;
          if ($scope.debug) console.warn('Error calling toggle function, defaulting to toggle:', err);
        }
      } else {
        newIsOpen = !!isOpenOrToggleFunction;
      }

      if ($scope.isOpen !== newIsOpen) {
        $scope.$evalAsync(function() {
          $scope.isOpen = newIsOpen;
        });
      }
    };

    /**
     * Set the getLastReport callback function
     * @param {function} fn - Function that returns the last report
     */
    $scope.setGetLastReport = function(fn) {
      if (typeof fn === 'function') {
        $scope.getLastReportFn = function() {
          fn().then(function(report) {
            $scope.$evalAsync(function() {
              $scope.retrievedReport = report;
            });
          }).catch(function(error) {
            if ($scope.debug) console.error('Error:', error);
            $scope.$evalAsync(function() {
              $scope.retrievedReport = { error: error.message };
            });
          });
        };
      }
    };

    // =============================================================================
    // COMPONENT CONTROL METHODS
    // =============================================================================

    /**
     * Toggle the isOpen state
     */
    $scope.toggleIsOpen = function() {
      // Clicked before the configuration and the patient data arrived: remember
      // it (the button shows a spinner) and open once everything is loaded.
      if ($scope.sdkStatus === 'loading') {
        $scope.openRequested = true;
        return;
      }
      if ($scope.sdkStatus !== 'ready') return;

      $scope.isOpen = !$scope.isOpen;
      const component = document.getElementById('sofia-component');
      if (component) {
        component.setAttribute('isopen', $scope.isOpen ? 'true' : 'false');
      }
    };

    /**
     * Get the last report from the component
     */
    $scope.getLastReport = function() {
      if ($scope.getLastReportFn) {
        $scope.retrievedReport = 'Loading...';
        $scope.getLastReportFn();
      }
    };

    /**
     * Handle activity events from the component (onEvent)
     * @param {Object} event - PHI-free SDK event: { name, family, level, ts, seq, payload, ... }
     */
    $scope.handleSdkEvent = function(event) {
      $scope.$evalAsync(function() {
        $scope.sdkEventCount += 1;
        $scope.sdkEvents = [event].concat($scope.sdkEvents).slice(0, MAX_EVENT_LOG);
        $scope.sdkEventsLog = $scope.sdkEvents.map(function(e) {
          return new Date(e.ts).toLocaleTimeString() + '  ' + e.name + '  ' + JSON.stringify(e.payload);
        }).join('\n');
      });
    };

    /**
     * Clear the SDK events log
     */
    $scope.clearSdkEvents = function() {
      $scope.sdkEvents = [];
      $scope.sdkEventCount = 0;
      $scope.sdkEventsLog = '';
    };

    // =============================================================================
    // DEBUG TOGGLE METHOD
    // =============================================================================

    /**
     * Update debug setting on the component
     */
    $scope.updateDebug = function() {
      const component = document.getElementById('sofia-component');
      if (component) {
        if ($scope.debug) {
          component.setAttribute('debug', 'true');
        } else {
          component.removeAttribute('debug');
        }
      }
    };

    // =============================================================================
    // TEMPLATE ID METHOD
    // =============================================================================

    /**
     * Apply template ID changes to the component
     */
    $scope.applyTemplateId = function() {
      const component = document.getElementById('sofia-component');
      if (component && $scope.templateId) {
        component.setAttribute('templateid', $scope.templateId);
      }
    };

    // =============================================================================
    // TEMPLATE EDITOR METHODS
    // =============================================================================

    /**
     * Toggle Template editor
     */
    $scope.toggleTemplateEditor = function() {
      // Entering or cancelling: start again from the applied template
      $scope.templateString = JSON.stringify($scope.templateObject, null, 2);
      $scope.templateError = '';
      $scope.isEditingTemplate = !$scope.isEditingTemplate;
    };

    /**
     * Validate Template JSON
     */
    $scope.validateTemplate = function() {
      try {
        JSON.parse($scope.templateString);
        $scope.templateError = '';
      } catch (e) {
        $scope.templateError = 'Invalid JSON: ' + e.message;
      }
    };

    /**
     * Apply Template changes
     */
    $scope.applyTemplate = function() {
      if ($scope.templateError) return;

      try {
        $scope.templateObject = JSON.parse($scope.templateString);
        $scope.templateJson = JSON.stringify($scope.templateObject); // For component binding
        templateEdited = true;
        $scope.updateComponentTemplate();
        $scope.isEditingTemplate = false;
      } catch (e) {
        $scope.templateError = 'Error applying Template: ' + e.message;
      }
    };

    /**
     * Update component template attribute
     */
    $scope.updateComponentTemplate = function() {
      const component = document.getElementById('sofia-component');
      if (component) {
        component.setAttribute('template', $scope.templateJson);
      }
    };

    // =============================================================================
    // PATIENT DATA EDITOR METHODS
    // =============================================================================

    /**
     * Toggle Patient Data editor
     */
    $scope.togglePatientDataEditor = function() {
      // Entering or cancelling: start again from the applied patient data
      $scope.patientDataString = JSON.stringify($scope.patientData, null, 2);
      $scope.patientDataError = '';
      $scope.isEditingPatientData = !$scope.isEditingPatientData;
    };

    /**
     * Validate Patient Data JSON
     */
    $scope.validatePatientData = function() {
      try {
        JSON.parse($scope.patientDataString);
        $scope.patientDataError = '';
      } catch (e) {
        $scope.patientDataError = 'Invalid JSON: ' + e.message;
      }
    };

    /**
     * Apply Patient Data changes
     */
    $scope.applyPatientData = function() {
      if ($scope.patientDataError) return;

      try {
        $scope.patientData = JSON.parse($scope.patientDataString);
        // The $watch on patientDataJson (below) sends it to the component
        $scope.patientDataJson = JSON.stringify($scope.patientData);
        patientDataEdited = true;
        $scope.isEditingPatientData = false;
      } catch (e) {
        $scope.patientDataError = 'Error applying Patient Data: ' + e.message;
      }
    };

    /**
     * Update component patientData attribute
     */
    $scope.updateComponentPatientData = function() {
      const component = document.getElementById('sofia-component');
      if (component && $scope.componentInitialized && $scope.patientDataJson) {
        component.setAttribute('patientdata', $scope.patientDataJson);
      }
    };

    // Patient data is not a one-time value: whenever the chart changes (a new
    // allergy, a new lab result, a request that finishes later), send it again.
    // The SDK uses the latest value for the next message or note.
    $scope.$watch('patientDataJson', function(newValue, oldValue) {
      if (newValue !== oldValue) $scope.updateComponentPatientData();
    });

    // =============================================================================
    // COMPONENT INITIALIZATION
    // =============================================================================

    /**
     * Check the configuration before mounting: no placeholder credentials and
     * no missing required value. Never mount the component with an empty or
     * undefined apikey / userid / patientid — `setAttribute('apikey', undefined)`
     * writes the text "undefined" and the SDK cannot recover from it.
     * @param {Object} config - Configuration object
     * @returns {string} error message, or '' when the configuration is valid
     */
    $scope.validateConfig = function(config) {
      // baseUrl is optional (auto-resolved for many keys), so it is not validated here.
      var placeholders = ['YOUR_API_KEY', 'YOUR_DEFAULT_USER_ID', 'YOUR_DEFAULT_PATIENT_ID', 'YOUR_TEMPLATE_ID'];
      var invalid = [];

      Object.keys(config).forEach(function(key) {
        if (typeof config[key] === 'string' && placeholders.indexOf(config[key]) !== -1) {
          invalid.push(key);
        }
      });

      if (invalid.length > 0) {
        var message = 'Placeholder credentials detected for: ' + invalid.join(', ') + '. Copy src/assets/environment.example.json to src/assets/environment.json and replace placeholder values with your credentials.';
        console.error('⚠️ Sofia SDK Configuration Error: ' + message + ' Contact enrique.alcazar@omniloy.com to obtain credentials.');
        return message;
      }

      var missing = ['apiKey', 'userId', 'patientId'].filter(function(key) {
        return typeof config[key] !== 'string' || config[key].trim() === '';
      });
      if (missing.length > 0) {
        return 'Missing required configuration: ' + missing.join(', ') + '.';
      }

      return '';
    };

    /**
     * Copy the loaded configuration to the scope
     * @param {Object} config - Configuration object
     */
    function applyConfig(config) {
      $scope.patientId = config.patientId;
      $scope.templateId = config.templateId;
      $scope.userId = config.userId;
      $scope.baseUrl = config.baseUrl;
      $scope.apiKey = config.apiKey;
      $scope.isOpen = config.isOpen;
      $scope.language = config.language || 'es';
      $scope.debug = config.debug ?? false;
      // Optional (SDK 1.0.9+) — attached to tracked events for analytics
      $scope.userMedicalSpecialty = config.userMedicalSpecialty || '';
      // Optional (SDK 1.0.13+) — version of your HIS/EMR, sent as the x-his-version header
      $scope.hisVersion = config.hisVersion || '';
    }

    /**
     * 1 of 4 — the SDK script has registered the <sofia-sdk> element.
     * If the script failed before (network error, blocked CDN), the <script>
     * tag of index.html is added again: a failed script is never retried by
     * the browser, so waiting again would only time out again.
     * @returns {Promise<void>}
     */
    function waitForSdkScript() {
      if (window.customElements.get('sofia-sdk')) return $q.resolve();

      return $q(function(resolve, reject) {
        function fail() {
          $timeout.cancel(timer);
          sdkScriptFailed = true;
          reject(new Error('The Sofia SDK script did not load. Check the <script> tag in index.html and the network.'));
        }

        var timer = $timeout(fail, SDK_SCRIPT_TIMEOUT_MS);

        if (sdkScriptFailed) {
          var previous = document.querySelector('script[src*="@omniloy/sofia-sdk"]');
          if (previous) {
            var script = document.createElement('script');
            script.src = previous.src;
            script.onerror = fail;
            previous.replaceWith(script);
          }
        }

        window.customElements.whenDefined('sofia-sdk').then(function() {
          $timeout.cancel(timer);
          sdkScriptFailed = false;
          resolve();
        });
      });
    }

    /**
     * An error about the credentials, so the banner can say who provides them.
     * @param {string} message
     * @returns {Error}
     */
    function configError(message) {
      var error = new Error(message);
      error.isConfigError = true;
      return error;
    }

    /**
     * 2 of 4 — the configuration (API key, base URL, user and patient ids).
     * In a real EMR this is the request to your own backend.
     * @returns {Promise<Object>}
     */
    function loadConfig() {
      return $http.get('assets/environment.json').then(
        function(response) {
          var config = response.data || {};
          var error = $scope.validateConfig(config);
          if (error) return $q.reject(configError(error));
          return config;
        },
        function() {
          return $q.reject(configError('Could not load assets/environment.json. Copy src/assets/environment.example.json to src/assets/environment.json and add your credentials.'));
        }
      );
    }

    /**
     * 3 of 4 — the patient data. In a real EMR this is one or several requests
     * for the chart (history, allergies, labs…); resolve only when ALL of them
     * have finished. Here it is simulated with a delay
     * (`simulatedPatientDataDelayMs` in environment.json) so the loading state
     * can be seen.
     * @param {Object} config - Configuration object
     * @returns {Promise<Object>}
     */
    function loadPatientData(config) {
      var delay = Number(config.simulatedPatientDataDelayMs) || 0;
      return $timeout(function() {
        return { ...DEFAULT_PATIENT_DATA, ...(config.patientData || {}) };
      }, delay);
    }

    /**
     * 4 of 4 — the template. Here it comes from assets/template.js, which is
     * already loaded; in a real EMR that requests it, return that request's
     * promise so the component waits for it too.
     * @returns {Promise<Object>}
     */
    function loadTemplate() {
      return $q.resolve(window.Template || {});
    }

    /**
     * Create the <sofia-sdk> element, configure it and only then add it to the
     * page, so the SDK never starts with missing attributes or callbacks.
     */
    function mountComponent() {
      var container = document.getElementById('sofia-mount');
      if (!container) throw new Error('The Sofia SDK container (#sofia-mount) was not found.');

      var component = document.createElement('sofia-sdk');
      component.id = 'sofia-component';
      setupSofIAComponent(component);
      container.replaceChildren(component);
      $scope.componentInitialized = true;
    }

    /**
     * Remove the <sofia-sdk> element (before loading again, or after an error).
     */
    function unmountComponent() {
      var container = document.getElementById('sofia-mount');
      if (container) container.replaceChildren();
      $scope.componentInitialized = false;
      $scope.getLastReportFn = null;
    }

    /**
     * Load everything the SDK needs and only then mount it:
     *   1. the SDK script  2. the configuration  3. the patient data  4. the template
     * If any of them fails nothing is mounted, the error is shown and the user
     * can retry. Also bound to the "Retry" button.
     */
    $scope.loadSdk = function() {
      $scope.sdkStatus = 'loading';
      $scope.sdkError = '';
      $scope.sdkErrorIsConfig = false;
      // The next attempt mounts a new element
      unmountComponent();

      $q.all([waitForSdkScript(), loadConfig(), loadTemplate()])
        .then(function(results) {
          var config = results[1];
          applyConfig(config);
          // Dev console only: a template edited by hand survives a retry
          if (!templateEdited) {
            $scope.templateObject = results[2];
            $scope.templateJson = JSON.stringify($scope.templateObject);
            if (!$scope.isEditingTemplate) {
              $scope.templateString = JSON.stringify($scope.templateObject, null, 2);
            }
          }
          return loadPatientData(config);
        })
        .then(function(patientData) {
          // Dev console only: patient data edited by hand survives a retry
          if (!patientDataEdited) {
            $scope.patientData = patientData;
            $scope.patientDataJson = JSON.stringify(patientData);
            if (!$scope.isEditingPatientData) {
              $scope.patientDataString = JSON.stringify(patientData, null, 2);
            }
          }

          // The user asked to open it while it was loading
          if ($scope.openRequested) {
            $scope.isOpen = true;
            $scope.openRequested = false;
          }

          // Everything is here: configure the element and add it to the page
          mountComponent();
          $scope.sdkStatus = 'ready';
        })
        .catch(function(error) {
          if ($scope.debug) console.error('Error loading the Sofia SDK:', error);
          unmountComponent();
          $scope.openRequested = false;
          $scope.sdkErrorIsConfig = !!(error && error.isConfigError);
          $scope.sdkError = (error && error.message) || 'Could not load the Sofia SDK.';
          $scope.sdkStatus = 'error';
        });
    };

    /**
     * Set all attributes and handlers on a <sofia-sdk> element that is not on
     * the page yet (mountComponent() adds it afterwards)
     * @param {HTMLElement} component - The SofIA component element
     */
    function setupSofIAComponent(component) {
      // ===== SDK INTEGRATION START =====
      // Minimal code needed to integrate the Sofia SDK web component.
      // Everything between START and END is the core integration pattern.

      // 1. Set required attributes
      // baseurl is optional; Omniloy tells you if your key needs it.
      // loadSdk() already checked that apiKey, userId and patientId have a value.
      if ($scope.baseUrl) {
        component.setAttribute('baseurl', $scope.baseUrl);
      }
      component.setAttribute('apikey', $scope.apiKey);
      component.setAttribute('userid', $scope.userId);
      component.setAttribute('patientid', $scope.patientId);
      if ($scope.templateId) {
        component.setAttribute('templateid', $scope.templateId);
      }

      // 2. Set optional attributes
      component.setAttribute('isopen', $scope.isOpen ? 'true' : 'false');
      component.setAttribute('language', $scope.language || 'es');
      if ($scope.debug) {
        component.setAttribute('debug', 'true');
      }
      // Doctor's medical specialty (SDK 1.0.9+) — optional, all-lowercase attribute
      if ($scope.userMedicalSpecialty) {
        component.setAttribute('usermedicalspecialty', $scope.userMedicalSpecialty);
      }
      // Version of your HIS/EMR (SDK 1.0.13+) — optional
      if ($scope.hisVersion) {
        component.setAttribute('hisversion', $scope.hisVersion);
      }

      // Set JSON attributes only if they are valid
      try {
        if ($scope.templateObject && Object.keys($scope.templateObject).length > 0) {
          component.setAttribute('template', JSON.stringify($scope.templateObject));
        }
      } catch (e) {
        if ($scope.debug) console.warn('Error setting template:', e);
      }

      try {
        if ($scope.patientData) {
          component.setAttribute('patientdata', JSON.stringify($scope.patientData));
        }
      } catch (e) {
        if ($scope.debug) console.warn('Error setting patientdata:', e);
      }

      // Extras (SDK 1.0.9) — one action button per category defined in the
      // schema (see assets/template.js). Requires both this attribute and a
      // wired `handleExtras` callback (below).
      try {
        if ($scope.templateExtrasObject && Object.keys($scope.templateExtrasObject).length > 0) {
          component.setAttribute('template-extras', JSON.stringify($scope.templateExtrasObject));
        }
      } catch (e) {
        if ($scope.debug) console.warn('Error setting template-extras:', e);
      }

      // Activity stream (SDK 1.0.11+) — which events `onEvent` (below) receives:
      // exact names ('recording.started'), family wildcards ('recording.*') or
      // '*'. Without a subscription the SDK delivers nothing.
      if ($scope.eventSubscriptions.length > 0) {
        component.setAttribute('event-subscriptions', JSON.stringify($scope.eventSubscriptions));
      }

      // 3. Set required callbacks
      component.handleReport = $scope.handleReport;
      component.setIsOpen = function(isOpenOrToggleFunction) {
        $scope.setIsOpen(isOpenOrToggleFunction);
        $timeout(function() {
          component.setAttribute('isopen', $scope.isOpen ? 'true' : 'false');
        }, 0);
      };
      component.setGetLastReport = function(fn) {
        $scope.setGetLastReport(fn);
      };

      // 4. Set optional callbacks
      // Insertion preview modal + EMR pre-fill (SDK 1.0.8):
      // onReportApply receives the report the doctor curated in the insertion
      // preview modal. The modal only renders when it is enabled for your API
      // key on the backend; otherwise reports arrive via handleReport (above).
      component.onReportApply = function(curated) {
        $scope.$evalAsync(function() {
          $scope.lastReport = curated;
          $scope.reports.push(curated);
        });
      };

      // updateTemplate lets the EMR feed already-typed field content into
      // generation so regeneration integrates it instead of overwriting it.
      // Return an object keyed by template property ids (see assets/template.js).
      component.updateTemplate = function() {
        return {
          reason_for_consultation: 'Follow-up for hypertension',
          treatment_plan: 'Continue current medication; recheck blood pressure in 2 weeks'
        };
      };

      // Optional: class-name overrides to style the insertion preview modal.
      component.insertionPreviewClassNames = { panel: 'sofia-preview-panel' };

      // Extras (SDK 1.0.9): fired when the user clicks a category button.
      // Items arrive exactly as the template-extras schema produced them — a
      // real EMR would map them to orders/bookings; the dev console just
      // displays them.
      component.handleExtras = function(extras) {
        $scope.$evalAsync(function() {
          $scope.lastExtras = extras;
        });
      };

      // Activity stream (SDK 1.0.11+): typed, PHI-free events about what is
      // happening inside the widget. A real host uses them to drive an
      // inactivity timeout, e.g. keep the session alive on 'recording.heartbeat'
      // (every ~30s while audio flows) and never close the widget between
      // 'report.generation_started' and 'report.settled'. The dev console just
      // logs them.
      component.onEvent = $scope.handleSdkEvent;

      // ===== SDK INTEGRATION END =====
    }

    // Load the script, the configuration and the patient data, then mount
    $scope.loadSdk();
  }
]);
