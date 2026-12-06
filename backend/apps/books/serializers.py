import re
import hmac
import hashlib
from rest_framework import serializers
from apps.academics.models import AcademicClass
from .models import BookProduct, BookOrder
from .services import normalize_indian_phone


class BookAcademicClassSerializer(serializers.ModelSerializer):
    class Meta:
        model = AcademicClass
        fields = ['id', 'name', 'slug', 'order']
        read_only_fields = fields


class BookProductPublicSerializer(serializers.ModelSerializer):
    """
    Public student/guest-facing serializer for books catalog.
    Strictly excludes pdf_key to prevent direct unauthorized access.
    """
    has_cover = serializers.SerializerMethodField()
    has_pdf = serializers.SerializerMethodField()
    academic_classes = BookAcademicClassSerializer(many=True, read_only=True)

    class Meta:
        model = BookProduct
        fields = [
            'id',
            'slug',
            'title',
            'subtitle',
            'description',
            'cover_image',
            'class_label',
            'academic_classes',
            'book_type',
            'exam_board',
            'pages',
            'has_solutions',
            'sample_images',
            'digital_price',
            'hardcopy_price',
            'original_price',
            'gst_percent',
            'is_published',
            'display_order',
            'stock_hardcopy',
            'highlights',
            'badge',
            'has_cover',
            'has_pdf',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def get_has_cover(self, obj):
        return bool(obj.cover_image)

    def get_has_pdf(self, obj):
        return bool(obj.pdf_key)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        from storage.service import storage_service
        if ret.get('cover_image'):
            ret['cover_image'] = storage_service.normalize_public_url(ret['cover_image'])
        ret['has_cover'] = bool(instance.cover_image)
        ret['has_pdf'] = bool(instance.pdf_key)
        return ret


class BookProductAdminSerializer(serializers.ModelSerializer):
    """
    Full admin serializer for BookProduct CRUD management.
    Includes pdf_key and internal stock controls.
    """
    has_cover = serializers.SerializerMethodField()
    has_pdf = serializers.SerializerMethodField()
    academic_classes = serializers.PrimaryKeyRelatedField(
        many=True, queryset=AcademicClass.objects.all(), required=False
    )

    def get_has_cover(self, obj):
        return bool(obj.cover_image)

    def get_has_pdf(self, obj):
        return bool(obj.pdf_key)

    class Meta:
        model = BookProduct
        fields = [
            'id',
            'slug',
            'title',
            'subtitle',
            'description',
            'cover_image',
            'has_cover',
            'class_label',
            'academic_classes',
            'book_type',
            'exam_board',
            'pages',
            'has_solutions',
            'sample_images',
            'digital_price',
            'hardcopy_price',
            'original_price',
            'gst_percent',
            'pdf_key',
            'has_pdf',
            'is_published',
            'display_order',
            'stock_hardcopy',
            'highlights',
            'badge',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'has_cover', 'has_pdf', 'created_at', 'updated_at']

    def get_has_cover(self, obj):
        return bool(obj.cover_image)

    def get_has_pdf(self, obj):
        return bool(obj.pdf_key)

    def create(self, validated_data):
        has_explicit_classes = 'academic_classes' in validated_data
        academic_classes = validated_data.pop('academic_classes', None)
        instance = BookProduct(**validated_data)
        if has_explicit_classes:
            instance._skip_auto_class_link = True
        instance.save()
        if academic_classes is not None:
            instance.academic_classes.set(academic_classes)
        return instance

    def update(self, instance, validated_data):
        if 'academic_classes' in validated_data:
            instance._skip_auto_class_link = True
        return super().update(instance, validated_data)

    def validate(self, attrs):
        data = super().validate(attrs)
        # Digital safety check: if publishing as digital-only (no hardcopy) without a PDF attached, reject
        is_published = data.get('is_published', getattr(self.instance, 'is_published', False) if self.instance else False)
        pdf_key = data.get('pdf_key', getattr(self.instance, 'pdf_key', '') if self.instance else '')
        digital_price = data.get('digital_price', getattr(self.instance, 'digital_price', 0) if self.instance else 0)
        hardcopy_price = data.get('hardcopy_price', getattr(self.instance, 'hardcopy_price', 0) if self.instance else 0)

        has_hardcopy = hardcopy_price and float(hardcopy_price) > 0
        has_digital = digital_price and float(digital_price) > 0

        if is_published and has_digital and not has_hardcopy and not pdf_key:
            raise serializers.ValidationError({
                'pdf_key': "Cannot publish digital-only book without attaching a PDF file."
            })
        return data

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        from storage.service import storage_service
        if ret.get('cover_image'):
            ret['cover_image'] = storage_service.normalize_public_url(ret['cover_image'])
        ret['has_cover'] = bool(instance.cover_image)
        ret['has_pdf'] = bool(instance.pdf_key)
        return ret


class BookOrderCreateSerializer(serializers.Serializer):
    """
    Validates guest checkout order initiation request.
    Server calculates financial amounts directly from the database product.
    """
    product_slug = serializers.CharField(max_length=150)
    format = serializers.ChoiceField(choices=BookOrder.Format.choices)
    buyer_name = serializers.CharField(max_length=150, min_length=2)
    buyer_phone = serializers.CharField(max_length=25)
    buyer_email = serializers.EmailField()

    # Required for physical hardcopy delivery
    shipping_address = serializers.CharField(max_length=500, required=False, allow_blank=True)
    city = serializers.CharField(max_length=100, required=False, allow_blank=True)
    state = serializers.CharField(max_length=100, required=False, allow_blank=True)
    pincode = serializers.CharField(max_length=10, required=False, allow_blank=True)

    def validate_buyer_phone(self, value):
        return normalize_indian_phone(value)

    def create(self, validated_data):
        has_explicit_classes = 'academic_classes' in validated_data
        academic_classes = validated_data.pop('academic_classes', None)
        instance = BookProduct(**validated_data)
        if has_explicit_classes:
            instance._skip_auto_class_link = True
        instance.save()
        if academic_classes is not None:
            instance.academic_classes.set(academic_classes)
        return instance

    def update(self, instance, validated_data):
        if 'academic_classes' in validated_data:
            instance._skip_auto_class_link = True
        return super().update(instance, validated_data)

    def validate(self, attrs):
        order_format = attrs.get('format')
        if order_format == BookOrder.Format.HARDCOPY:
            address = (attrs.get('shipping_address') or '').strip()
            city = (attrs.get('city') or '').strip()
            state = (attrs.get('state') or '').strip()
            pincode = (attrs.get('pincode') or '').strip()

            if not address or len(address) < 5:
                raise serializers.ValidationError({'shipping_address': 'Complete street address is required for physical book delivery.'})
            if not city:
                raise serializers.ValidationError({'city': 'City is required.'})
            if not state:
                raise serializers.ValidationError({'state': 'State is required.'})
            if not pincode or not re.match(r'^\d{6}$', pincode):
                raise serializers.ValidationError({'pincode': 'Valid 6-digit Indian PIN code is required.'})

        return attrs


class BookOrderPublicSerializer(serializers.ModelSerializer):
    """
    Public receipt serializer for guests viewing their order confirmation or tracking status.
    Partially masks phone and email for guest privacy.
    Provides download link if order is paid and format is digital.
    """
    product_title = serializers.CharField(source='product.title', read_only=True)
    product_slug = serializers.CharField(source='product.slug', read_only=True)
    product_cover_image = serializers.CharField(source='product.cover_image', read_only=True)
    masked_email = serializers.SerializerMethodField()
    masked_phone = serializers.SerializerMethodField()
    can_download = serializers.SerializerMethodField()
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = BookOrder
        fields = [
            'public_id',
            'product_title',
            'product_slug',
            'product_cover_image',
            'format',
            'buyer_name',
            'masked_email',
            'masked_phone',
            'shipping_address',
            'city',
            'state',
            'pincode',
            'base_amount',
            'gst_amount',
            'total_amount_paise',
            'status',
            'shipping_status',
            'tracking_id',
            'courier',
            'paid_at',
            'invoice_number',
            'download_expires_at',
            'download_count',
            'max_downloads',
            'can_download',
            'download_url',
            'created_at',
        ]
        read_only_fields = fields

    def get_masked_email(self, obj):
        email = obj.buyer_email or ''
        if '@' in email:
            parts = email.split('@')
            user_part = parts[0]
            masked_user = user_part[:2] + '***' if len(user_part) > 2 else user_part + '***'
            return f"{masked_user}@{parts[1]}"
        return email

    def get_masked_phone(self, obj):
        phone = obj.buyer_phone or ''
        if len(phone) >= 10:
            return f"{phone[:3]}****{phone[-3:]}"
        return phone

    def get_can_download(self, obj):
        from django.utils import timezone
        if obj.format != BookOrder.Format.DIGITAL or obj.status != BookOrder.Status.PAID:
            return False
        if not obj.download_token:
            return False
        if obj.download_expires_at and timezone.now() > obj.download_expires_at:
            return False
        if obj.download_count >= obj.max_downloads:
            return False
        return True

    def get_download_url(self, obj):
        if not self.get_can_download(obj):
            return None
        request = self.context.get('request')
        if not request:
            return None
        token = request.query_params.get('token')
        if not token:
            return None
        incoming_hash = hashlib.sha256(token.encode('utf-8')).hexdigest()
        if not hmac.compare_digest(obj.download_token or '', incoming_hash):
            return None
        return f"/api/books/orders/{obj.public_id}/download/?token={token}"


class BookOrderAdminSerializer(serializers.ModelSerializer):
    """
    Comprehensive admin serializer for inspecting, searching, and managing student book orders.
    """
    product_title = serializers.CharField(source='product.title', read_only=True)
    product_slug = serializers.CharField(source='product.slug', read_only=True)
    total_inr = serializers.SerializerMethodField()

    class Meta:
        model = BookOrder
        fields = [
            'id',
            'public_id',
            'product',
            'product_title',
            'product_slug',
            'format',
            'buyer_name',
            'buyer_phone',
            'buyer_email',
            'shipping_address',
            'city',
            'state',
            'pincode',
            'base_amount',
            'gst_amount',
            'total_amount_paise',
            'total_inr',
            'razorpay_order_id',
            'razorpay_payment_id',
            'status',
            'shipping_status',
            'tracking_id',
            'courier',
            'admin_note',
            'download_token',
            'download_expires_at',
            'download_count',
            'max_downloads',
            'invoice_number',
            'paid_at',
            'ip_address',
            'user',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id', 'public_id', 'razorpay_order_id', 'razorpay_payment_id',
            'base_amount', 'gst_amount', 'total_amount_paise', 'paid_at',
            'created_at', 'updated_at'
        ]

    def get_total_inr(self, obj):
        return round(obj.total_amount_paise / 100, 2)


class BookOrderUpdateShippingSerializer(serializers.Serializer):
    """
    Validates shipping status and tracking updates by institute admins.
    """
    shipping_status = serializers.ChoiceField(choices=BookOrder.ShippingStatus.choices)
    tracking_id = serializers.CharField(max_length=100, required=False, allow_blank=True)
    courier = serializers.CharField(max_length=100, required=False, allow_blank=True)
    admin_note = serializers.CharField(required=False, allow_blank=True)
