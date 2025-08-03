// Charger les variables d'environnement depuis le fichier .env
require('dotenv').config();

// Importer les classes et fonctions nécessaires depuis les librairies
const { 
    Client, 
    GatewayIntentBits, 
    Partials, 
    ChannelType, 
    EmbedBuilder, 
    ButtonBuilder, 
    ButtonStyle, 
    ActionRowBuilder 
} = require('discord.js');
const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    StreamType,
} = require('@discordjs/voice');
const path = require('path');

// Récupérer les identifiants depuis les variables d'environnement
const { 
    DISCORD_TOKEN, 
    GUILD_ID, 
    VOICE_CHANNEL_ID, 
    CONTROL_CHANNEL_ID, 
    STAFF_CHANNEL_ID, // Variable pour le salon du staff
    STAFF_ROLE_ID     // Variable pour le rôle du staff
} = process.env;

// Créer une instance du client Discord avec les permissions (Intents) nécessaires
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers, 
    ],
    partials: [Partials.Channel],
});

// Créer un lecteur audio global
const player = createAudioPlayer();

// Fonction pour créer une ressource audio qui peut être jouée
function createResource() {
    const filePath = path.join(__dirname, 'audio.ogg');
    console.log(`Tentative de création d'une ressource audio à partir de : ${filePath}`);
    try {
        const resource = createAudioResource(filePath, { 
            inputType: StreamType.OggOpus,
            inlineVolume: true 
        });
        
        if (resource.volume) {
            resource.volume.setVolume(0.25); 
            console.log('Volume de la ressource audio défini à 25%');
        } else {
            console.warn('Le contrôle du volume n\'est pas disponible pour cette ressource.');
        }

        return resource;
    } catch (error) {
        console.error('Erreur lors de la création de la ressource audio :', error);
        return null; 
    }
}

// Quand le lecteur audio a fini de jouer un son, on relance le même son pour faire une boucle
player.on(AudioPlayerStatus.Idle, () => {
    console.log('Audio terminé, relance de la boucle.');
    const audioResource = createResource();
    if (audioResource) {
        player.play(audioResource);
    } else {
        console.error('Impossible de relancer la boucle car la ressource audio n\'a pas pu être créée.');
    }
});

// Quand le bot est prêt et connecté à Discord
client.once('ready', async () => {
    console.log(`Bot connecté en tant que ${client.user.tag} !`);
    await new Promise(resolve => setTimeout(resolve, 1000));
    joinAndPlay();
});

// Fonction principale pour rejoindre le salon et jouer l'audio
async function joinAndPlay() {
    try {
        const guild = client.guilds.cache.get(GUILD_ID);
        if (!guild) {
            return console.error(`Serveur (Guild) non trouvé avec l'ID : ${GUILD_ID}`);
        }

        const voiceChannel = guild.channels.cache.get(VOICE_CHANNEL_ID);
        if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
            return console.error(`Salon vocal non trouvé ou invalide avec l'ID : ${VOICE_CHANNEL_ID}`);
        }

        console.log(`Tentative de connexion au salon vocal : ${voiceChannel.name}`);
        const connection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
        });

        connection.on(VoiceConnectionStatus.Ready, () => {
            console.log('Connexion vocale établie avec succès !');
            connection.subscribe(player);
            const audioResource = createResource();
            if (audioResource) {
                player.play(audioResource);
                console.log('Lecture audio démarrée en boucle.');
            } else {
                console.error('La ressource audio n\'a pas pu être créée. La lecture est impossible.');
            }
        });

        connection.on(VoiceConnectionStatus.Disconnected, async () => {
            console.warn('Déconnecté du salon vocal. Tentative de reconnexion dans 5 secondes...');
            try {
                await Promise.race([
                    entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
                    entersState(connection, VoiceConnectionStatus.Ready, 5_000),
                ]);
                console.log('Reconnexion réussie !');
            } catch (error) {
                console.error('Impossible de se reconnecter, destruction de la connexion.');
                connection.destroy();
            }
        });

        connection.on(VoiceConnectionStatus.Destroyed, () => {
            console.log('La connexion vocale a été détruite.');
            player.stop();
        });

    } catch (error) {
        console.error('Une erreur est survenue lors de la connexion au salon vocal :', error);
    }
}

// Écouter les messages pour une commande de contrôle (optionnel)
client.on('messageCreate', async message => {
    if (message.author.bot || message.channel.id !== CONTROL_CHANNEL_ID) return;
    if (message.content === '!rejoin') {
        console.log('Commande !rejoin reçue. Tentative de reconnexion...');
        await joinAndPlay();
        message.reply('Tentative de reconnexion au salon vocal.');
    }
});

// Écouter les mises à jour des salons vocaux
client.on('voiceStateUpdate', async (oldState, newState) => {
    // S'assure que l'utilisateur a rejoint le bon salon et qu'il ne s'agit pas du bot
    if (newState.channelId === VOICE_CHANNEL_ID && oldState.channelId !== VOICE_CHANNEL_ID) {
        if (newState.member.user.bot) return;

        const userJoined = newState.member.user;
        const channelToSend = newState.guild.channels.cache.get(STAFF_CHANNEL_ID); 

        if (!channelToSend) {
            console.error(`Le salon de contrôle (ID: ${STAFF_CHANNEL_ID}) n'a pas été trouvé.`);
            return;
        }

        const embed = new EmbedBuilder()
            .setColor(0xFF0000) 
            .setTitle('Nouvelle demande d\'aide en attente !')
            .setDescription(`Veuillez prendre en charge ${userJoined} en BDA.`)
            .setTimestamp();
        
        const takeChargeButton = new ButtonBuilder()
            .setCustomId('take_charge_button')
            .setLabel('Prendre en charge')
            .setStyle(ButtonStyle.Success);
        
        const row = new ActionRowBuilder()
            .addComponents(takeChargeButton);
        
        const mention = `<@&${STAFF_ROLE_ID}>`;
        await channelToSend.send({ 
            content: `${mention}, une personne a besoin d'aide !`, 
            embeds: [embed], 
            components: [row] 
        });
    }
});

// Gérer les interactions (clic sur un bouton)
client.on('interactionCreate', async interaction => {
    if (!interaction.isButton()) return;
    
    if (interaction.customId === 'take_charge_button') {
        const staffUser = interaction.user;
        await interaction.reply({
            content: `${staffUser} a pris en charge la demande.`,
        });
        
        const originalMessage = interaction.message;
        const disabledRow = new ActionRowBuilder()
            .addComponents(
                ButtonBuilder.from(originalMessage.components[0].components[0]).setDisabled(true)
            );
        await originalMessage.edit({ components: [disabledRow] });
    }
});

// Connexion du bot à Discord avec le token
client.login(DISCORD_TOKEN);