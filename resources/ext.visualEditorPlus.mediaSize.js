( function ( ve, OO ) {
	const config = require( './config.json' );
	const sizes = config.sizes || {};
	const presets = Object.keys( sizes )
		.map( ( label ) => ( { label: label, width: parseInt( sizes[ label ], 10 ) } ) )
		.filter( ( preset ) => preset.width > 0 );

	// Allow sizes larger than the original file (scaled up by the browser)
	const origSyncScalableToType = ve.dm.MWImageNode.static.syncScalableToType;
	ve.dm.MWImageNode.static.syncScalableToType = function ( type, mediaType, scalable ) {
		origSyncScalableToType.apply( this, arguments );
		if ( mediaType !== 'AUDIO' ) {
			scalable.setEnforcedMax( false );
		}
	};

	const proto = ve.ui.MediaSizeWidget.prototype;

	const iconNames = [
		'visualEditorPlusImageSizeSmall',
		'visualEditorPlusImageSizeMedium',
		'visualEditorPlusImageSizeLarge'
	];

	function createPresetItem( data, preset, index ) {
		const iconIndex = presets.length > 1 ?
			Math.round( index * ( iconNames.length - 1 ) / ( presets.length - 1 ) ) : 1;
		return new OO.ui.ButtonOptionWidget( {
			data: data,
			icon: iconNames[ iconIndex ],
			label: preset.label,
			invisibleLabel: true,
			title: preset.label + ' (' + preset.width + 'px)'
		} );
	}

	function addPresetItems( widget ) {
		if ( widget.presetItems || !widget.sizeTypeSelect || widget.noDefaultDimensions ) {
			return;
		}
		const customItem = widget.sizeTypeSelect.findItemFromData( 'custom' );
		if ( !customItem ) {
			return;
		}
		widget.sizeTypeSelect.findItemFromData( 'default' ).setLabel( mw.msg( 'visualeditorplus-mediasize-label-original' ) );
		widget.presetItems = presets.map( ( preset, index ) => createPresetItem( 'preset-' + preset.label, preset, index ) );
		widget.sizeTypeSelect.addItems(
			widget.presetItems,
			widget.sizeTypeSelect.items.indexOf( customItem )
		);
	}

	function isPresetItem( item ) {
		return !!item && String( item.getData() ).indexOf( 'preset-' ) === 0;
	}

	// Highlight the preset matching the current width, otherwise fall back to Custom
	function syncPresetHighlight( widget ) {
		if ( !widget.presetItems || !widget.scalable || widget.scalable.isDefault() ) {
			return;
		}
		const width = +widget.getCurrentDimensions().width;
		const index = presets.findIndex( ( p ) => p.width === width );
		const selected = widget.sizeTypeSelect.findSelectedItem();
		if ( index !== -1 ) {
			widget.sizeTypeSelect.selectItem( widget.presetItems[ index ] );
		} else if ( isPresetItem( selected ) ) {
			widget.sizeTypeSelect.selectItem( widget.sizeTypeSelect.findItemFromData( 'custom' ) );
		}
	}

	const origOnSizeTypeChoose = proto.onSizeTypeChoose;
	proto.onSizeTypeChoose = function ( item ) {
		if ( !isPresetItem( item ) ) {
			return origOnSizeTypeChoose.apply( this, arguments );
		}

		const preset = presets[ this.presetItems.indexOf( item ) ];
		// Presets are shortcuts for a custom width
		origOnSizeTypeChoose.call( this, this.sizeTypeSelect.findItemFromData( 'custom' ) );
		if ( preset && this.scalable.getRatio() ) {
			this.setCurrentDimensions( { width: preset.width } );
		}
		this.sizeTypeSelect.selectItem( item );
		this.validateDimensions();
	};

	// Presets count as the 'custom' size type everywhere else
	const origGetSizeType = proto.getSizeType;
	proto.getSizeType = function () {
		const selected = this.sizeTypeSelect.findSelectedItem();
		return isPresetItem( selected ) ? 'custom' : origGetSizeType.apply( this, arguments );
	};

	proto.isValid = function () {
		if ( this.getSizeType() !== 'custom' ) {
			return true;
		}
		if ( this.dimensions.getDefaults() && this.dimensions.isEmpty() ) {
			return true;
		}
		if ( !isNaN( +this.dimensions.getWidth() ) && !isNaN( +this.dimensions.getHeight() ) ) {
			return this.scalable.isCurrentDimensionsValid();
		}
		return false;
	};

	const origSetCurrentDimensions = proto.setCurrentDimensions;
	proto.setCurrentDimensions = function () {
		const result = origSetCurrentDimensions.apply( this, arguments );
		syncPresetHighlight( this );
		return result;
	};

	const origSetScalable = proto.setScalable;
	proto.setScalable = function () {
		const result = origSetScalable.apply( this, arguments );
		syncPresetHighlight( this );
		return result;
	};

	const origUpdateDisabled = proto.updateDisabled;
	proto.updateDisabled = function () {
		addPresetItems( this );
		origUpdateDisabled.apply( this, arguments );
		if ( this.presetItems ) {
			const disabled = this.isDisabled();
			this.presetItems.forEach( ( item ) => item.setDisabled( disabled ) );
		}
		return this;
	};

	// Quick size buttons in the context popup of an image
	const contextProto = ve.ui.MWMediaContextItem.prototype;
	const origRenderBody = contextProto.renderBody;

	contextProto.renderBody = function () {
		origRenderBody.apply( this, arguments );

		const mediaTag = this.model.getAttribute( 'mediaTag' ) || 'img';
		if ( mediaTag !== 'img' || this.isReadOnly() || !this.isEditable() ) {
			return;
		}

		const items = [ new OO.ui.ButtonOptionWidget( {
			data: 'default',
			label: mw.msg( 'visualeditorplus-mediasize-label-original' )
		} ) ].concat( presets.map( ( preset, index ) => createPresetItem( preset.width, preset, index ) ) );
		this.sizeSelect = new OO.ui.ButtonSelectWidget( {
			items: items,
			classes: [ 've-ui-visualEditorPlus-contextSizeSelect' ]
		} );
		this.sizeSelect.connect( this, { choose: 'onSizeChoose' } );
		this.$body.append( this.sizeSelect.$element );
		this.updateSizeSelection();
	};

	contextProto.updateSizeSelection = function () {
		if ( !this.sizeSelect ) {
			return;
		}
		if ( this.model.getAttribute( 'defaultSize' ) ) {
			this.sizeSelect.selectItemByData( 'default' );
			return;
		}
		const width = +this.model.getAttribute( 'width' );
		const item = this.sizeSelect.items.find( ( i ) => i.getData() === width );
		if ( item ) {
			this.sizeSelect.selectItem( item );
		} else {
			this.sizeSelect.selectItem( null );
		}
	};

	contextProto.onSizeChoose = function ( item ) {
		const node = this.model;
		const data = item.getData();
		const surfaceModel = this.context.getSurface().getModel();
		const scalable = node.getScalable();
		const attrs = {};

		if ( data === 'default' ) {
			const defaults = scalable.getDefaultDimensions();
			attrs.defaultSize = true;
			if ( defaults && defaults.width ) {
				attrs.width = defaults.width;
				attrs.height = defaults.height;
			}
		} else {
			const ratio = scalable.getRatio() ||
				( node.getAttribute( 'width' ) / node.getAttribute( 'height' ) );
			const dimensions = ve.dm.Scalable.static.getDimensionsFromValue( { width: data }, ratio );
			attrs.defaultSize = false;
			attrs.width = dimensions.width;
			attrs.height = dimensions.height;
			// type=frame is not resizeable
			if ( node.getAttribute( 'type' ) === 'frame' ) {
				attrs.type = 'thumb';
			}
		}

		surfaceModel.getLinearFragment( node.getOuterRange(), true ).changeAttributes( attrs );
		this.updateSizeSelection();
	};
}( ve, OO ) );
