var locationsMap = {};
(function ($) {
  $(document).ready(function () {
    // Locations Map
    locationsMap = {
      $window: $(window),
      $mapWrap: $('#js-locations_map_and_list'),
      $form: $('#js-locations_map_form'),
      $useCurLoc: $('#js-use_cur_loc'),
      $curLocButton: $('#js-cur_loc_button'),
      $curLocButtonMobile: $('#js-cur_loc_button_mobile'),
      $locationHeroTile: $('.co-page_hero--title'),
      $locationSectionTitle: $('.location_search--title'),
      $locationSectionLegend: $('.location_search--intro'),
      dialogOpened : false,
      filtersContent : '',
      $curLocButton_NearBy: $('.header_atms_nearby'),
      $listViewButton: $('#js-list_view_button'),
      formEls: {
        $filterTypeToggle: $('#js-filter_type_toggle'),
        $text: $('#js-locations_map_text'),
        $filtersToggle: $('#js-locations_filters_toggle'),
        $filtersWrap: $('#js-locations_filters_wrap'),
        $lsFilters: $('.js-ls_filter_input'),
        $lsAnswers: $('.js-answer'),
        $lsFiltersLegend: $('.js-ls_filter_legend_input'),
        $textReset: $('#js-text_reset'),
        $errorWrapper: $('#js_error_wrap'),
        $errorNoOptionsSelected: $('#js_error_wrap_options')
      },
      formVals: {
        text: '',
        latLng: {
          lat: '',
          lng: ''
        },
        zip: '',
        lsFilters: [],
        fromDrag: false,
        showNearby: false,
        haveGeo: false,
        firstMapLoaded: false,
        isInitialPageLoad: false,
        isZipSearch: false,
        locationTalley: ''
      },
      usrLocation: {
        lat: '',
        lng: ''
      },
      loadingSpinner: '<div class="locations_map--loading" id="js-locations_loading"><span class="locations_map--loading_text">Loading Locations</span><span class="locations_map--loading_spinner"></span></div>',
      loadingGeolocationSpinner: '<div class="locations_map--loading" id="js-locations_loading"><span class="locations_map--loading_text">Getting Your Location</span><span class="locations_map--loading_spinner"></span></div>',
      screenSize: 'small',
      resizeTimer: '',
      curRequest: $(),
      map: '',
      geocoder: new google.maps.Geocoder(),
      autocomplete: '',
      bounds: new google.maps.LatLngBounds(),
      pins: [],
      latlngSet: [],
      $prevListItem: $(),
      rawLocationsData: '',
      windowHash: DOMPurify.sanitize(window.location.hash.replace("#", "")),
      noResults: function () {
        var that = this;
        that.map = '';
        locationsMap.$mapWrap
                .html('<div class="locations_map--no_results">' + psAtmMapPhpVariables['noResultsMessage'] + '</div>')
                .fadeIn();
        locationsMap.$mapWrap.css('min-height', 'auto');
        locationsMap.updateInterfaceAfterNoResults();
      },
      loadData: function (scrollToTop) {
        scrollToTop = scrollToTop === false ? scrollToTop : true;
        var that = this;
        // cancel a previous request if it is still in progress
        if ('readyState' in that.curRequest && that.curRequest.readyState !== 4) {
          that.curRequest.abort();
        }
        if (!that.formVals.fromDrag) {
          that.formVals.locationTalley = '';
        }
        $.ajax({
          method: "POST",
          dataType: "html",
          url: psAtmMapPhpVariables['pluginUrl'] + 'ajax-apiToggle.php',
          context: document.body,
          data: that.formVals,
          beforeSend: function (data) {
            that.$mapWrap
                    .append(that.loadingSpinner)
                    .fadeIn();
            if (scrollToTop) {
              that.scrollToMapTop();
            }
            that.curRequest = data;

          },
          htmlType: 'html'
        })
        .done(function (data) {
          $data = jQuery(data);
          that.$mapWrap
              .append($data)
              .addClass('loaded');
          that.formVals.locationTalley = locationTalley;
          that.rawLocationsData = locationData;
          that.formVals.firstMapLoaded = true;
          if (that.formVals.showNearby) {
            that.displayNearby();
          }
          if (that.formVals.fromDrag) {
            that.rawLocationsData = locationData;
            that.addPins();
          } else {
            that.initializeMap();
          }
          $('#js-locations_loading').remove();
          that.formVals.isInitialPageLoad = false;
          if(typeof locationsMap.filtersContent === 'object') {
            locationsMap.filtersContent.close();
          }
        })
        .error(function () {
          $('#js-locations_loading').remove();
        });
      },
      nearbyMapStatus: {
        active: function () {
          $('#js-nearby_wrap').removeClass('hidden');
          $('#js-nearby_messages').removeClass('hidden');
        },
        done: function () {
          $('#js-near_by_maps_wrap').removeClass('hidden');
          $('#js-near_by_message').removeClass('hidden');
          $('#js-near_by_message_loading').addClass('hidden');
          $('#js-near_by_message_fail').addClass('hidden');
        },
        fail: function () {
          $('#js-near_by_message_loading').addClass('hidden');
          $('#js-near_by_message_fail').removeClass('hidden');
        },
      },
      displayNearby: function () {
        if (locationsMap.formVals.haveGeo) {
          if (locationsMap.rawLocationsData.length > 0) {
            locationsMap.nearbyMapStatus.done();
          }
        } else {
          // if no dispaly message
        }
      },
      clearPins: function () {
        var pinsLength = locationsMap.pins.length;
        for (var i = 0; i < pinsLength; i++) {
          locationsMap.pins[i].setMap(null);
        }
        locationsMap.pins = [];
        locationsMap.latlngSet = [];
      },
      checkPinPosition: function (x) {
        // this makes sure that the makers do not have exactly the same coordinates
        var latLng = x.latitude + ',' + x.longitude;
        if ($.inArray(latLng, locationsMap.latlngSet) != -1) {
          x.longitude = x.longitude * 1 + 0.00001;
          x.longitude = locationsMap.checkPinPosition(x);
        } else {
          locationsMap.latlngSet.push(x.latitude + ',' + x.longitude);
        }
        return x.longitude;
      },
      scrollListToCurrentInfo: function (refID) {
        var that = this;
        that.$prevListItem.removeClass('current');
        var locationsListItemID = '#js-ReferenceID-' + refID,
                $locationsListItem = $(locationsListItemID);
        $($locationsListItem[0]).addClass('current');
        that.$prevListItem = $($locationsListItem[0]);
        var $locationsList = $('#js-locations_list'),
                locationsListItemPosition = $locationsListItem.position().top;
        $locationsList.scrollTop($locationsList.scrollTop() + $locationsListItem.position().top - 67);
      },
      toggleInfoWindowFromList: function ($listItem, opening, callback) {
        var that = this,
                xID = $listItem.attr('id'),
                refID = xID.substring(15, xID.length),
                pinsLength = that.pins.length;
        // find the pin in the pins array
        for (var i = 0; i < pinsLength; i++) {
          if (that.pins[i].ReferenceID == refID) {
            if (opening) {
              that.pins[i].infoWindow.open(that.map, that.pins[i]);
            } else {
              that.pins[i].infoWindow.close();
            }
          }
        }
        callback();
      },
      toggleLocationsItemFromList: function (x) {
        var that = this,
                $x = $(x),
                $parentItem = $x.parent('.js-locations_list_item');
        if ($parentItem.hasClass('current')) {
          // close stuff
          that.toggleInfoWindowFromList($parentItem, false, function () {
            $parentItem.removeClass('current');
            that.$prevListItem = $parentItem;
          });
        } else {
          // open stuff
          that.toggleInfoWindowFromList($parentItem, true, function () {
            that.$prevListItem.removeClass('current');
            $parentItem.addClass('current');
            that.$prevListItem = $parentItem;
          });
        }
      },
      recenterOnPinFromList: function (x) {
        var that = this,
                $parent = $(x).parents('.js-locations_list_item'),
                parentId = $parent.attr('id'),
                itemId = parentId.replace('js-ReferenceID-', ''),
                pinsLength = that.pins.length;
        for (var i = 0; i < pinsLength; i++) {
          var curPin = that.pins[i];
          if (curPin.ReferenceID == itemId) {
            curPin.infoWindow.close();
            curPin.infoWindow.open(that.map, curPin);
            return;
          }
        }
      },
      buildLocationDataForTemplate: function (x) {
        var that = this,
                data = {
                  classes: '',
                  titleClasses: '',
                  id: x.id,
                  mapPinUrl: '',
                  mapPinAlt: '',
                  name: '',
                  street: x.address.street,
                  city: x.address.city,
                  state: x.address.state,
                  zip: x.address.zip,
                  phone: false,
                  customAtmInfo: '',
                  customAtmMedia: '',
                  hours: false,
                  latitude: x.latitude,
                  longitude: x.longitude,
                  directions: x.directions,
                  bonusInfo: false,
                  distance: false,
                  pageLinkData: false,
                  street_view_link: '',
                  properties: ''
                };
        if ( x.hours !== '' ) {
          data.hours = [ x.hours ];
        }
        if (x.phone.length > 0) {
          data.phone = {
            phoneNumber: '(' + x.phone.slice(0, 3) + ') ' + x.phone.slice(3, 6) + '-' + x.phone.slice(6)
          };
        }
        if (x.distance != '') {
          data.distance = {
            distanceVal: x.distance
          }
        }
        if (x.branchname != '') {
          data.name = x.branchname;
        } else {
          data.name = x.name;
        }
        if (x.type == 'branch') {
          data.mapPinAlt = 'Branch Map Pin';
        } else {
          data.mapPinAlt = 'ATM Map Pin';
        }
        data.mapPinUrl = psAtmMapPhpVariables.mapPinUrl;
        if (x.type == 'branch') {
          data.classes += ' is-institution_branch';
        }
        if (Array.isArray(x.bonusInfo)) {
          data.bonusInfo = {
            items: []
          }
          var bonusInfoLength = x.bonusInfo.length;
          for (var i = 0; i < bonusInfoLength; i++) {
            data.bonusInfo.items.push(x.bonusInfo[i]);
          }
        }
        if (x.pageLinkData != '') {
          data.pageLinkData = {
            featImage: x.pageLinkData.feat_image,
            permalink: x.pageLinkData.permalink
          }
        }
        if (typeof x.customAtmInfo != 'undefined') {
          if (x.customAtmInfo.length > 0) {
            data.customAtmInfo = x.customAtmInfo;
          }
        }
        if (typeof x.customAtmMedia != 'undefined') {
          if (x.customAtmMedia.length > 0) {
            data.customAtmMedia = x.customAtmMedia;
          }
        }

        if (typeof x.street_view_link != 'undefined') {
          if (x.street_view_link != '') {
            data.street_view_link = x.street_view_link;
          }
        }
        if (typeof x.properties != 'undefined') {
          if (x.properties != '') {
            data.properties = x.properties;
          }
        }
        return data;
      },
      createLocationsListItem: function (x) {
        var that = this,
                html = '',
                data = that.buildLocationDataForTemplate(x);
        html = Mustache.render(psAtmMapPhpVariables.templates.locationsListItem, data);
        if (x.type == 'branch') {
          var dataString = JSON.stringify(data);
          dataString = btoa(unescape(encodeURIComponent(dataString)));
          html = $(html).attr('data-locationInfo', dataString);
          html = html.prop('outerHTML');
        }
        return html;
      },
      addLocationToList: function (x) {
        var that = this;
        html = that.createLocationsListItem(x);
        $('#js-locations_list').append($(html));
      },
      loadPin: function (x) {
        var that = this;
        uniqueToggle = true,
                pinsLength = that.pins.length;
        for (var i = 0; i < pinsLength; i++) {
          if (that.pins[i].id == x.id) {
            uniqueToggle = false;
          }
        }
        if (uniqueToggle) {
          if (that.formVals.fromDrag) {
            that.addLocationToList(x);
          }
          // setup the pin
          if (x.customPinUrl != '') {
            x['mapPinUrl'] = x.customPinUrl;
          } else if (x.name == psAtmMapPhpVariables['institutionName'] && x.type == 'branch') {
            x['mapPinUrl'] = psAtmMapPhpVariables['branchIconUrl'];
          } else if (x.type == 'branch') {
            x['mapPinUrl'] = psAtmMapPhpVariables['allBranchIconUrl'];
          } else {
            x['mapPinUrl'] = psAtmMapPhpVariables['genericAtmPin'];
          }
          // add the info window
          var tplData = that.buildLocationDataForTemplate(x);
          x.longitude = that.checkPinPosition(x);
          x.longitude = parseFloat(x.longitude);
          x.latitude = parseFloat(x.latitude);
          var pin = that.addMapMarker(x, tplData, that.map, function () {
            that.scrollListToCurrentInfo(x.id);
          });
          that.pins.push(pin);
          that.bounds.extend({lat: x.latitude, lng: x.longitude});
        }
      },
      addMapMarker: function (x, tplData, map, pinClickCalback) {
        var that = this,
                pin = new google.maps.Marker({
                  position: {
                    lat: x.latitude,
                    lng: x.longitude
                  },
                  map: map,
                  icon: {
                    url: psAtmMapPhpVariables.mapPinUrl,
                    scaledSize: new google.maps.Size(20, 20),
                  },
                  ReferenceID: x.id
                });
        google.maps.event.addListener(pin, 'click', function () {
          pin.infoWindow.open(map, pin);
          pinClickCalback();
        });
        var infoWindowOptions = {
          content: Mustache.render(psAtmMapPhpVariables.templates.locationInfoWindow, tplData),
          marker: pin,
          offset: {
            top: '-20px'
          },
          padding: '10px',
          closeWhenOthersOpen: true,
          maxWidth: '200px',
          panOnOpen: true
        };
        if (psAtmMapPhpVariables.infoWindowCentering == 'enabled') {
          infoWindowOptions['edgeOffset'] = {
            top: 155,
            right: 20,
            bottom: 20,
            left: 20
          };
        }
        pin.infoWindow = new SnazzyInfoWindow(infoWindowOptions);
        return pin;
      },
      addUserDot: function () {
        var that = this;
        userDot = new google.maps.Marker({
          position: {
            lat: that.usrLocation.lat,
            lng: that.usrLocation.lng
          },
          map: that.map,
          icon: psAtmMapPhpVariables.userDotUrl
        });
      },
      addPins: function () {
        var that = this;
        // load each pin to the map
        var rawLocationsDataLength = that.rawLocationsData.length;
        for (var i = 0; i < rawLocationsDataLength; i++) {
          that.loadPin(that.rawLocationsData[i]);
        }
        if (!that.formVals.fromDrag && that.usrLocation.lat !== '') {
          that.addUserDot();
        }
      },
      initialLoadPins: function () {
        var that = this;
        that.clearPins();
        // set the area of the map
        that.bounds = new google.maps.LatLngBounds();
        that.addPins();
        // if we have data and a map
        var rawLocationsDataLength = that.rawLocationsData.length;
        if (rawLocationsDataLength > 0 && that.map) {
          // fit the map to the area where the pins are
          that.map.fitBounds(that.bounds);
          // wait for the map to finish loading
          google.maps.event.addListenerOnce(that.map, 'idle', function () {
            // if there are more than 20 pins
            if (that.pins.length > 20) {
              // zoom the map in one level
              that.map.setZoom(that.map.getZoom() + 1);
            }
            $('#js-locations_map iframe').attr('title', psAtmMapPhpVariables.institutionName + ' Locations Map');
          });
        }
      },
      initAutocomplete: function () {
        var that = this;
        that.autocomplete = new google.maps.places.Autocomplete(that.formEls.$text[0]);
        that.autocomplete.addListener('place_changed', function () {
          locationsMap.initFormSubmission();
        });
      },
      initializeMap: function () {
        var that = this,
                locationsLength = that.rawLocationsData.length,
                locationsListItems = '';

        for (var i = 0; i < locationsLength; i++) {
          locationsListItems += that.createLocationsListItem(that.rawLocationsData[i]);
        }
        if (that.map) {
          // just replace the list items
          var $locationsList = $('body').find('#js-locations_list');
          $locationsList.html(locationsListItems);
        } else {
          locationsMap.$mapWrap
                  .html('');
          // put the whole map html and list into place
          var data = {
            locationsListItems: locationsListItems
          };
          var html = Mustache.render(psAtmMapPhpVariables.templates.mapWrapLocationsListWrap, data);
          that.$mapWrap.append(html);
          var mapOptions = {};
          if (psAtmMapPhpVariables.hideMapSatelite) {
            mapOptions.fullscreenControl = false;
            mapOptions.mapTypeControl = false;
            mapOptions.streetViewControl = false;
          }
          // console.log('----- Making Fresh google.maps.Map() Call -----');
          // this should only happen once per page view
          that.map = new google.maps.Map(document.getElementById('js-locations_map'), mapOptions);
          if (typeof dataLayer != 'undefined') {
            dataLayer.push({
              'event': 'BottleDrop Google Maps API Call',
              'apiType': 'Map Load',
              'apiData': 'Main Map'
            });
          }
          that.map.addListener('dragend', function () {
            that.mapMove();
          });
        }
        if (that.rawLocationsData.length > 0) {
          locationsMap.$mapWrap.css('min-height', '500px');
          that.initialLoadPins();
        } else {
          that.noResults();
        }
      },
      getLatLngGeocode: function(zip, callback) {
        var that = this,
            location = false;
        if (typeof dataLayer != 'undefined') {
          dataLayer.push({
            'event': 'BottleDrop Google Maps API Call',
            'apiType': 'Geocode',
            'geoCodeVal': zip
          });
        }
        that.geocoder.geocode({'address': zip}, function (results, status) {
          if (status == 'OK') {
            location = {
              'lng': results[0].geometry.location.lng(),
              'lat': results[0].geometry.location.lat()
            };
            that.formVals.zip = '';
          }
          that.finishGetGeo(location, callback)
        });
      },
      getLatLngLocal: function(zip, callback) {
        var that = this,
            location = false;
        var xhr = new XMLHttpRequest();
        xhr.open( 'GET', psAtmMapPhpVariables['pluginUrl'] + 'ajax-zipCodeGeo.php?zip=' + zip );
        xhr.onload = function() {
          if ( xhr.status == 200 ) {
            if ( xhr.responseText === 'noresults' ) {
              that.getLatLngGeocode(zip, callback);
            } else {
              var data = JSON.parse(xhr.responseText);
              location = {
                'lat': data.lat,
                'lng': data.lng
              };
              if (typeof dataLayer != 'undefined') {
                dataLayer.push({
                  'event': 'BottleDrop Google Maps API Call',
                  'apiType': 'Local Zip Lookup',
                  'geoCodeVal': zip
                });
              }
              that.finishGetGeo(location, callback)
            }
          } else {
            console.log(xhr.status);
          }
        };
        xhr.send();
      },
      finishGetGeo: function(location, callback) {
        var that = this;
        if ( location ) {
          that.formVals.latLng.lng = location.lng;
          that.formVals.latLng.lat = location.lat;
          callback();
        } else {
          that.noResults();
        }
      },
      checkFormVals: function (callback) {
        var that = this,
            textToGeocode = that.formVals.text.toLowerCase();
        if (textToGeocode != '') {
          if (/(^\d{5}$)|(^\d{5}-\d{4}$)/.test(textToGeocode)) {
            // this is a zip code
            that.getLatLngLocal(textToGeocode, callback);
          } else {
            that.getLatLngGeocode(textToGeocode, callback);
          }
        } else {
          //If no text is present, then we will execute the default callback
          callback();
        }
      },
      setFormVals: function () {
        var that = this,
            lsFiltersLength = that.formEls.$lsFilters.length;
        that.formVals.fromDrag = false;
        that.formVals.text = DOMPurify.sanitize(that.formEls.$text.val());
        /*if (lsFiltersLength > 0) {
          that.formVals.lsFilters = [];
          for (var i = 0; i < lsFiltersLength; i++) {
            var $curFilter = $(that.formEls.$lsFilters[i]);
            if ($curFilter.is(':checked')) {
              var newVal = $curFilter.val().replace('ls_filters_', '');
              that.formVals.lsFilters.push(newVal);
            }
          }
        }*/
        if (locationsMap.checkAnswerSelected(locationsMap.formEls.$lsAnswers)) {
          that.formVals.lsFilters = [];
          var answerSelected = locationsMap.getAnswerSelected(locationsMap.formEls.$lsAnswers)[0];
          if(!answerSelected.no_filter_all_stores) {
            var filtersSelected = answerSelected.filter;
            for(let i = 0; i < filtersSelected.length; i++){
              console.log(filtersSelected[i]);
              that.formVals.lsFilters.push(filtersSelected[i]);
            }
          }
        }
      },
      mapMove: function () {
        // get the new map center
        var newCenter = locationsMap.map.getCenter().toUrlValue(),
                rawLatLng = newCenter.split(','),
                latDiff = Math.abs(locationsMap.formVals.latLng.lat - rawLatLng[0]),
                lngDiff = Math.abs(locationsMap.formVals.latLng.lng - rawLatLng[1]),
                distanceThreshold = 0.001;
        if (latDiff >= distanceThreshold || lngDiff >= distanceThreshold) {
          locationsMap.formVals.latLng.lat = rawLatLng[0];
          locationsMap.formVals.latLng.lng = rawLatLng[1];
          // set the override to use lat/lng not address
          locationsMap.formVals.fromDrag = true;
          // load data
          locationsMap.loadData(false);
        }
      },
      builtUrl: function () {
        var answer = locationsMap.getAnswerSelected(locationsMap.formEls.$lsAnswers);
        var extra_query = "";
        if (typeof answer !== 'undefined' && typeof answer[0] !== 'undefined') {
          if(answer[0].type == 'filtering') {
            extra_query = '?question='+answer[0].question;
          } else if (answer[0].type == 'trigger') {
            extra_query = '?question='+answer[0].related_question;
          }else if (answer[0].type == 'still') {
            extra_query = '?question='+answer[0].question;
          }
          if ( typeof answer[0].answer !== 'undefined' && answer[0].answer > 0) {
            extra_query += '&ans='+answer[0].answer;
          }
        }
        if(locationsMap.formVals.text != "") {
          extra_query += '&text='+locationsMap.formVals.text;
        } else {
          extra_query += '&text='+locationsMap.formVals.latLng.lat+', '+locationsMap.formVals.latLng.lng;
        }
        if(locationsMap.formVals.latLng.lng != "") {
          extra_query += '&latLng_lng='+locationsMap.formVals.latLng.lng;
        }
        if(locationsMap.formVals.latLng.lat != "") {
          extra_query += '&latLng_lat='+locationsMap.formVals.latLng.lat;
        }
        return window.location.origin+window.location.pathname+window.location.hash+extra_query;
      },
      checkAnswerSelected: function (items) {
        var checked = false;
        items.each(function(){
            if($(this).is(':checked')){
                checked = true;
                return false;
            }
        });
        return checked;
      },
      getAnswerSelected: function (items) {
        var answer = [];
        items.each(function(){
            if($(this).is(':checked')){
                data = {};
                data ["question"] = $(this).data('answerAll').parent_question.ID;
                data ["related_question"] = typeof ($(this).data('answerAll').related_question) === "object" ? $(this).data('answerAll').related_question.ID : "";
                data ["related_question_title"] = typeof ($(this).data('answerAll').related_question) === "object" ? $(this).data('answerAll').related_question.post_title : "";;
                data ["no_filter_all_stores"] = $(this).data('answerNoFiltersAllStores');
                data ["filter"] = $(this).data('answerFilters');
                data ["hero_title"] = $(this).data('heroTitle');
                data ["search_title"] = $(this).data('searchTitle');
                data ["section_title"] = $(this).data('sectionTitle');
                data ["section_legend"] = $(this).data('sectionLegend');
                data ["services"] = $(this).data('services');
                data ["other_services"] = $(this).data('otherServices');
                data ["message_bottom"] = $(this).data('messageBottom');
                data ["type"] = $(this).data('answerType');
                data ["answer"] = parseInt($(this).val());
                data ["handler"] = $(this);
                answer.push(data);
                return false;
            }
        });
        return answer;
      },
      initFormSubmission: function (notCheckForEmptyText) {
        var validate = typeof notCheckForEmptyText !== 'undefined' ? notCheckForEmptyText : false;
        var that = this;
        var answerSelected = locationsMap.checkAnswerSelected(locationsMap.formEls.$lsAnswers);
        var answerObject = locationsMap.getAnswerSelected(locationsMap.formEls.$lsAnswers);
        if ((that.formEls.$text.val() != '' && (answerSelected)) ||
                ((answerSelected) && answerObject[0].type == 'trigger')
                ||
                ((answerSelected) && answerObject[0].type == 'still')
                ||
                ((answerSelected) && answerObject[0].type == 'filtering' && that.$useCurLoc.prop('checked'))
                || validate) {
          if(answerObject[0].type == 'trigger') {
            locationsMap.setFormVals();
            window.history.pushState({}, $(document).find("title").text(), locationsMap.builtUrl());
            locationsMap.updateInterfaceAfterTrigger(answerObject[0]);
          } else if( answerObject[0].type == 'filtering' ) {
            if (!that.$useCurLoc.prop('checked')) {
              that.scrollToMapTop();
              var stateObj = {  };
              locationsMap.updateInterfaceAfterSearch();
              locationsMap.setFormVals();
              locationsMap.checkFormVals(function () {
                window.history.pushState(stateObj, $(document).find("title").text(), locationsMap.builtUrl());
                locationsMap.loadData();
              });
            } else {
              locationsMap.searchByCurLoc();
            }
          } else if ( answerObject[0].type == 'still' ){
            locationsMap.updateInterfaceAfterStill(answerObject[0]);
          }
          if ( answerObject[0].type != 'trigger' ) {
            locationsMap.updateInterfaceValues(answerObject[0]);
          }
        } else {
          if (that.formEls.$text.val() == ""){
            that.formEls.$errorNoOptionsSelected.addClass('hidden');
            that.formEls.$errorWrapper.removeClass('hidden');
            return false;
          }
          if (!answerSelected) {
            that.formEls.$errorWrapper.addClass('hidden');
            that.formEls.$errorNoOptionsSelected.removeClass('hidden');
          }
        }
      },
      setLocationMessageBottom: function (answer) {
        if(answer.message_bottom != "") {
          $('.location_search--extra_bottom').remove();
          $('.location_search--input_row').before('<div class="location_search--extra_bottom">'+answer.message_bottom+'</div>');
        }
      },
      setLocationServices: function (answer) {
        if(answer.services != "") {
          $('.locations_location_services_availables.services').remove();
          $('.locations_map_and_list').after(answer.services);
        }
      },
      setLocationOtherServices: function (answer) {
        if(answer.other_services != "") {
          $('.locations_location_services_availables.other_services').remove();
          $('.locations_map_and_list').after(answer.other_services);
        }
      },
      setQuestionTitle: function (answer) {
        if(answer.related_question_title != "") {
          $('.location_search--filters_title.question').html(answer.related_question_title);
        }
      },
      setSearchTitle: function (answer) {
        if(answer.search_title != "") {
          $('.location_search--filters_title.search_label').html(answer.search_title);
        } else {
          $('.location_search--filters_title.search_label').html('Change city or zip code');
        }
      },
      setLocationHeroTitle: function (answer) {
        locationsMap.$locationHeroTile.html(answer.hero_title);
      },
      setLocationSectionTitle: function (answer) {
        var title = "";
        if(locationsMap.formVals.text != "") {
          title = locationsMap.formVals.text;
        } else {
          title =  locationsMap.formVals.latLng.lat+', '+locationsMap.formVals.latLng.lng;
        }
        locationsMap.$locationSectionTitle.html('in '+ title);
      },
      setLocationSectionDescription: function (answer) {
        if(answer.section_legend != "") {
          if(locationsMap.$locationSectionLegend.length == 0) {
            $('.location_search--intro').remove();
            $('form legend').append('<div class="location_search--intro">'+answer.section_legend+'</div>');
          } else {
            locationsMap.$locationSectionLegend.html(answer.section_legend);
          }
        }
      },
      initialMapLoad: function () {
        var that = this;
        // check for autocomplete
        if (psAtmMapPhpVariables.autoCompleteSearch) {
          that.initAutocomplete();
        }
        // check for geolocation data
        if ('geolocation' in navigator && that.windowHash == 'nearby') {
          that.formVals.showNearby = true;
          that.nearbyMapStatus.active();
          that.searchByCurLoc();
        } else {
          var answerSelected = locationsMap.checkAnswerSelected(locationsMap.formEls.$lsAnswers);
          var answerObject = locationsMap.getAnswerSelected(locationsMap.formEls.$lsAnswers);
          if (answerSelected && answerObject[0].type == 'filtering') {
            that.setFormVals();
            locationsMap.checkFormVals(function () {
              locationsMap.updateInterfaceAfterSearch();
              locationsMap.loadData();
            });
          }
        }
      },
      updateInterfaceAfterStill: function (answerObject) {
        $('.location_search--filters_title.search_label').hide();
        $('.location_search--filters_title.question').hide();
        $('.location_search--filters_questions_answers ').hide();
        $('.location_search--input_row').hide();
        $('.location_search--filters_outer_wrap').hide();
        $('fieldset legend').show();
        $('.location_search--title').hide();
        answerObject.handler.prop('checked', false);
      },
      updateInterfaceAfterTrigger: function (answerObject) {
        locationsMap.formEls.$lsAnswers.parent().addClass('hidden');
        answerObject.handler.parent().removeClass('hidden');
        answerObject.handler.parent().children().addClass('hidden');
        answerObject.handler.parent().find('.answer_radio_wrapper').removeClass('hidden');
        locationsMap.formEls.$errorWrapper.addClass('hidden');
        locationsMap.formEls.$errorNoOptionsSelected.addClass('hidden');
        answerObject.handler.prop('checked', false);
      },
      updateInterfaceAfterSearch: function () {
        locationsMap.formEls.$errorWrapper.addClass('hidden');
        locationsMap.formEls.$errorNoOptionsSelected.addClass('hidden');
        $('.location_search--filters_title.question').hide();
        $('.location_search--filters_questions_answers ').hide();
        $('.location_search--cur_loc_button').hide();
        $('.locations_location_start_over').show();
      },
      updateInterfaceAfterNoResults: function () {
        locationsMap.formEls.$errorWrapper.addClass('hidden');
        locationsMap.formEls.$errorNoOptionsSelected.addClass('hidden');
        $('.locations_location_services_availables.services').hide();
        $('.locations_location_services_availables.other_services').hide();
        $('.location_search--extra_bottom').hide();
        $('.location_search--filters_questions_answers ').hide();
        $('.location_search--cur_loc_button').hide();
        $('.locations_location_start_over').show();
      },
      updateInterfaceValues : function(answerObject) {
        locationsMap.setLocationHeroTitle(answerObject);
        locationsMap.setLocationSectionTitle(answerObject);
        locationsMap.setLocationSectionDescription(answerObject);
        locationsMap.setSearchTitle(answerObject);
        locationsMap.setQuestionTitle(answerObject);
        locationsMap.setLocationOtherServices(answerObject);
        locationsMap.setLocationServices(answerObject);
        locationsMap.setLocationMessageBottom(answerObject);
      },
      useMyCurLoc : function (manipulator) {
        var that = typeof manipulator !== 'undefined' ? manipulator : this;
        console.log(that.$useCurLoc.prop('checked'));
        if(that.$useCurLoc.prop('checked')){
          $('.location_search--filters_submit').prop('disabled', true);
          navigator.geolocation.getCurrentPosition(
              function (position) {
                console.log('Got Location');
                that.formVals.latLng.lat = position.coords.latitude;
                that.usrLocation.lat = position.coords.latitude;
                that.formVals.latLng.lng = position.coords.longitude;
                that.usrLocation.lng = position.coords.longitude;
                that.formVals.haveGeo = true;
                that.formVals.fromDrag = false;
                that.formVals.isInitialPageLoad = false;
                that.clearTextInput();
                $('.location_search--filters_submit').prop('disabled', false);
              },
              function (err) {
                console.log('didnt get location');
                console.log(err);
                that.$useCurLoc.prop('disabled', true);
                $('.location_search--filters_submit').prop('disabled', false);
              },
              {
                maximumAge: 0
              }
            );
        }
      },
      searchByCurLoc: function (manipulator) {
        var that = typeof manipulator !== 'undefined' ? manipulator : this;
        var answerSelected = locationsMap.checkAnswerSelected(locationsMap.formEls.$lsAnswers);
        var answerObject = locationsMap.getAnswerSelected(locationsMap.formEls.$lsAnswers);
        if (answerSelected ) {
          that.scrollToMapTop();
          that.formVals.fromDrag = false;
          that.$mapWrap
                  .fadeIn();
                    var stateObj = {  };
                    window.history.pushState(stateObj, $(document).find("title").text(), locationsMap.builtUrl());
                    if (that.checkAnswerSelected(that.formEls.$lsAnswers)) {
                      that.formVals.lsFilters = [];
                      var answerSelected = that.getAnswerSelected(that.formEls.$lsAnswers)[0];
                      if(!answerSelected.no_filter_all_stores) {
                        var filtersSelected = answerSelected.filter;
                        for(let i = 0; i < filtersSelected.length; i++){
                          that.formVals.lsFilters.push(filtersSelected[i]);
                        }
                      }
                    }
                    that.loadData();
                    that.updateInterfaceAfterSearch();
                    that.updateInterfaceValues(answerObject[0]);
        } else {
          that.formEls.$errorNoOptionsSelected.removeClass('hidden');
        }
      },
      openFilters: function () {
        locationsMap.formEls.$filtersToggle.removeClass('closed');
        locationsMap.formEls.$filtersWrap.removeClass('closed');
      },
      closeFilters: function () {
        locationsMap.formEls.$filtersToggle.addClass('closed');
        locationsMap.formEls.$filtersWrap.addClass('closed');
      },
      toggleFilters: function (x) {
        if ($(x).hasClass('closed')) {
          locationsMap.openFilters();
        } else {
          locationsMap.closeFilters();
        }
      },
      filters: {
        activate: {
          atms: function () {
            locationsMap.formEls.$atmFilters.removeClass('closed');
          },
          branches: function () {
            locationsMap.formEls.$branchFilters.removeClass('closed');
          }
        },
        deactivate: {
          atms: function () {
            locationsMap.formEls.$atmFilters.addClass('closed');
          },
          branches: function () {
            locationsMap.formEls.$branchFilters.addClass('closed');
          }
        }
      },
      setFilterType: function () {
        var that = this,
                filterType = that.formEls.$filterTypeToggle.find(':checked').val();
        if (filterType == 'atms') {
          // show the atm filters
          that.filters.activate.atms();
          that.filters.deactivate.branches();
        } else if (filterType == 'branches') {
          // show the branch filters
          that.filters.deactivate.atms();
          that.filters.activate.branches();
        } else {
          // hide both kinds of filters
          that.filters.deactivate.atms();
          that.filters.deactivate.branches();
        }
      },
      clearTextInput: function () {
        var that = this;
        that.formEls.$text.val('').change();
      },
      scrollToPos: function (position) {
        $("html, body").stop().animate({
          scrollTop: position
        }, 500, 'swing', function () {});
      },
      scrollToMapTop: function () {
        var that = this;
        if ( that.formVals.isInitialPageLoad == false ) {
          var mapWrapPos = that.$mapWrap.offset();
          that.scrollToPos(mapWrapPos.top - 100);
        }
      },
      scrollToListView: function () {
        var that = this,
                listViewOffset = $('#locationslistwrap').offset();
        that.scrollToPos(listViewOffset.top);
      },
      setScreenSize: function () {
        var that = this,
                curWinSize = that.$window.width(),
                smallMax = 624,
                mediumMax = 1024;
        if (curWinSize > mediumMax) {
          that.screenSize = 'large';
        } else if (curWinSize > mediumMax) {
          that.screenSize = 'medium';
        } else {
          that.screenSize = 'small';
        }
      }
    };
    locationsMap.$form.submit(function (e) {
      e.preventDefault();
      if(locationsMap.dialogOpened){
        locationsMap.formVals.showNearby = true;
        locationsMap.formVals.isInitialPageLoad = false;
        locationsMap.setFormVals();
        locationsMap.nearbyMapStatus.active();
        locationsMap.searchByCurLoc();
      } else {
        locationsMap.initFormSubmission();
      }

    });
    locationsMap.$mapWrap.on('click', '.js-locations_list_item_toggle', function () {
      locationsMap.toggleLocationsItemFromList(this);
    });
    locationsMap.$mapWrap.on('click', '.js-back_to_map_link', function (e) {
      e.preventDefault();
      locationsMap.scrollToMapTop();
    });
    locationsMap.$mapWrap.on('click', '.js-locations_item_meta', function () {
      locationsMap.recenterOnPinFromList(this);
    });

    locationsMap.formEls.$text.click(function (e) {
      e.preventDefault();
      locationsMap.$useCurLoc.prop('checked', false);
    });
    locationsMap.formEls.$textReset.click(function (e) {
      e.preventDefault();
      locationsMap.clearTextInput();
    });
    locationsMap.$listViewButton.click(function (e) {
      e.preventDefault();
      locationsMap.scrollToListView();
    });
    locationsMap.formEls.$filtersToggle.click(function () {
      locationsMap.toggleFilters(this);
    });
    locationsMap.formEls.$lsAnswers.each(function(){
        $(this).click(function () {
          locationsMap.formEls.$errorNoOptionsSelected.addClass('hidden');
          if($(this).data('answerAll')['type'] == 'trigger' || $(this).data('answerAll')['type'] == 'still'){
            locationsMap.$curLocButton.prop('disabled', true);
            locationsMap.$curLocButtonMobile.prop('disabled', true);
          } else if ($(this).data('answerAll')['type'] == 'linked') {
            window.location.href = $(this).data('answerAll')['link']['url'];
          } else {
            locationsMap.$curLocButton.prop('disabled', false);
            locationsMap.$curLocButtonMobile.prop('disabled', false);
          }
        })
    });
    locationsMap.formEls.$lsFiltersLegend.click(function (e) {
      if (locationsMap.formEls.$text.val() != '') {
        var filter_id = $(this).data('form_filter_id');
        var filter_legend_status = $(this).is(':checked');
        locationsMap.formEls.$lsFilters.each(function (index, element) {
          if ($(this).attr('id') == filter_id) {
            $(this).attr('checked', filter_legend_status);
          }
        });
      } else {
        e.preventDefault();
      }
      locationsMap.checkFormVals(function () {
        locationsMap.initFormSubmission();
      });
    });
    locationsMap.formEls.$lsFiltersLegend.click(function (e) {
      if (locationsMap.formEls.$text.val() != '') {
        var filter_id = $(this).data('form_filter_id');
        var filter_legend_status = $(this).is(':checked');
        locationsMap.formEls.$lsFilters.each(function (index, element) {
          if ($(this).attr('id') == filter_id) {
            $(this).attr('checked', filter_legend_status);
          }
        });
      } else {
        e.preventDefault();
      }
      locationsMap.checkFormVals(function () {
        locationsMap.initFormSubmission();
      });
    });
    locationsMap.formEls.$lsFilters.click(function (e) {
      var filter_id = $(this).data('legend_filter_id');
      var filter_form_status = $(this).is(':checked');
      locationsMap.formEls.$lsFiltersLegend.each(function (index, element) {
        if ($(this).attr('id') == filter_id) {
          $(this).attr('checked', filter_form_status);
        }
      });
    });
    locationsMap.$curLocButton.click(function () {
      locationsMap.searchByCurLoc();
    });
    locationsMap.$useCurLoc.click(function () {
      locationsMap.useMyCurLoc();
    });

    /*locationsMap.$curLocButtonMobile.click(function () {
      locationsMap.dialogOpened = true;
      locationsMap.filtersContent = $.featherlight($("#js-locations_map_form"),
                                      {persist: true,
                                        afterClose: function(event){
                                          $('#js-locations_map_wrap').prepend(locationsMap.filtersContent.$content);
                                          locationsMap.dialogOpened = false;
                                        }
                                      });
    });
    locationsMap.$curLocButton_NearBy.click(function () {
      locationsMap.windowHash = DOMPurify.sanitize(window.location.hash.replace("#", ""))
      if (locationsMap.windowHash != 'nearby') {
        locationsMap.formVals.showNearby = true;
        locationsMap.nearbyMapStatus.active();
        locationsMap.searchByCurLoc();
        window.location.hash('#nearby');
        locationsMap.windowHash = DOMPurify.sanitize(window.location.hash.replace("#", ""));
      }
    });*/
    // locationsMap.formEls.$filterTypeToggle.change(function() {
    //   locationsMap.setFilterType();
    // });
    locationsMap.initialMapLoad();
    locationsMap.setScreenSize();
    locationsMap.$window.resize(function () {
      clearTimeout(locationsMap.resizeTimer);
      locationsMap.resizeTimer = setTimeout(function () {
        // do resize stuff here
        locationsMap.setScreenSize();
      }, 200);
    });
    //
    // Field & Label Animations
    //
    var $aniFields = $('.js-ani_field'),
            testAniField = function (x) {
              var $x = $(x),
                      $label = $x.siblings('.js-ani_field_label');
              if ($x.val() != '') {
                $label.addClass('active');
              } else {
                $label.removeClass('active');
              }
            };
    $aniFields.keyup(function () {
      testAniField(this);
    });
    $aniFields.change(function () {
      testAniField(this);
    });
  }); // end $(document).ready()
  //Code for manage the back and forward button
  $(window).bind('popstate', function(){
    window.location.href = window.location.href;
  });
})(jQuery);